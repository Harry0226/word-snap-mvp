"""Render Word Snap's entire built-in dictionary with the local Qwen3-TTS clone."""

import argparse
import fcntl
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

os.environ.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", TOKENIZERS_PARALLELISM="false")
ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "output/bai"
OUT = ROOT / "docs/audio/bai-v1"


def atomic(file, data):
    file.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=file.parent, delete=False) as f:
        f.write(data)
    os.chmod(f.name, 0o644)
    os.replace(f.name, file)


def config():
    ap = argparse.ArgumentParser()
    ap.add_argument(
        "--engine", type=Path, default=Path.home() / "Documents/ChatGPT/Finalexam-review/VoiceClone"
    )
    ap.add_argument("--reference", type=Path, default=Path.home() / "Desktop/柏老师语音包.mp3")
    ap.add_argument("--ref-text", help="Reference transcript, defaults to output/bai/reference.txt")
    ap.add_argument("--batch", type=int, default=8)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--mirror", type=Path, action="append", default=[])
    ap.add_argument("--beautiful", type=Path, help="Reuse the selected long-vowel Beautiful recording")
    ap.add_argument("--catalog-only", action="store_true")
    options = ap.parse_args()
    if options.batch < 1:
        ap.error("--batch must be positive")
    return options


def name(r):
    return r["lang"] + "/" + r["id"] + ".mp3"


def load_tasks():
    subprocess.run(["node", str(ROOT / "tools/bai_inventory.js")], check=True, stdout=subprocess.DEVNULL)
    data = json.loads((WORK / "inventory.json").read_text())
    return data["clips"], data["first"]


def save_index(clips, first, done, mirrors):
    catalog = {"version": 1, "total": len(clips), "en": [], "zh": []}
    for item in clips:
        if name(item) in done:
            catalog[item["lang"]].append(item["id"])
    for w in first:
        if all(l + "/" + w["keys"][l] + ".mp3" in done for l in ["en", "zh"]):
            catalog["sample"] = {"sourceType": "builtin", "en": w["en"], "zh": w["zh"]}
            break
    body = json.dumps(catalog, ensure_ascii=False, separators=(",", ":")).encode()
    for out in [OUT] + mirrors:
        atomic(out / "catalog.json", body)
        atomic(out / "catalog.js", b"window.WORD_SNAP_BAI_CATALOG = " + body + b";\n")


def publish(src, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists() and os.path.samefile(src, dst):
        return
    tmp = dst.with_suffix(".tmp")
    tmp.unlink(missing_ok=True)
    try:
        os.link(src, tmp)
    except OSError:
        shutil.copyfile(src, tmp)
    os.replace(tmp, dst)


def render(opt):
    clips, first = load_tasks()
    if opt.beautiful:
        selected = next(c for c in clips if c["lang"] == "en" and c["text"] == "beautiful")
        sound = subprocess.check_output(
            [
                "ffmpeg",
                "-nostdin",
                "-loglevel",
                "error",
                "-i",
                str(opt.beautiful),
                "-ar",
                "24000",
                "-ac",
                "1",
                "-map_metadata",
                "-1",
                "-c:a",
                "libmp3lame",
                "-b:a",
                "56k",
                "-f",
                "mp3",
                "pipe:1",
            ]
        )
        if len(sound) < 800:
            raise ValueError("Empty Beautiful recording")
        atomic(OUT / name(selected), sound)
    done = set()
    for c in clips:
        key = name(c)
        if (OUT / key).exists() and (OUT / key).stat().st_size > 800:
            done.add(key)
            for out in opt.mirror:
                publish(OUT / key, out / key)
    save_index(clips, first, done, opt.mirror)
    if opt.catalog_only or len(done) == len(clips):
        return
    import mlx.core as mx
    import numpy as np
    from mlx_audio.tts import load
    from reference import SR, prepare_clip

    if not opt.ref_text:
        opt.ref_text = (WORK / "reference.txt").read_text().strip()
    if not opt.ref_text:
        raise ValueError("Missing reference transcript")
    x, info = prepare_clip(opt.reference)
    print(time.ctime(), "start", len(done), len(clips), info)
    mx.set_cache_limit(180 * 1024**2)
    model = load(str(opt.engine / "models/Qwen3-TTS-0.6B-8bit"))
    ref = mx.array(x)
    speaker = model.extract_speaker_embedding(ref)
    mx.eval(speaker)
    model.extract_speaker_embedding = lambda *a, **kw: speaker
    # Keep the full voice prompt for conditioning, and 2 seconds of context for the waveform decoder.
    decode = model._decode_icl_generated_codes
    model._decode_icl_generated_codes = lambda generated_codes, ref_codes: decode(
        generated_codes, ref_codes[..., -25:]
    )

    def encode(row):
        c, y = row
        if len(y) < 0.23 * SR or not np.isfinite(y).all() or np.max(np.abs(y)) < 0.003:
            return None
        db = 10 * np.log10(np.mean(y[: len(y) // 240 * 240].reshape(-1, 240) ** 2, axis=1) + 1e-10)
        good = np.flatnonzero(db > max(-59, db.max() - 33))
        if not len(good):
            return None
        y = y[max(0, good[0] * 240 - 2160) : min(len(y), good[-1] * 240 + 3100)].copy()
        if len(y) < 0.22 * SR:
            return None
        y *= 0.89 / np.max(np.abs(y))
        y[:150] *= np.linspace(0, 1, 150)
        y[-450:] *= np.linspace(1, 0, 450)
        cmd = [
            "ffmpeg",
            "-nostdin",
            "-loglevel",
            "error",
            "-f",
            "f32le",
            "-ar",
            str(SR),
            "-ac",
            "1",
            "-i",
            "pipe:0",
            "-af",
            "highpass=f=72,afftdn=nr=11:nf=-41:gs=5,alimiter=limit=0.94:level=false:latency=true",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "56k",
            "-f",
            "mp3",
            "pipe:1",
        ]
        data = subprocess.run(cmd, input=y.astype("<f4").tobytes(), capture_output=True, check=True).stdout
        key = name(c)
        if len(data) < 800:
            return None
        atomic(OUT / key, data)
        for dest in opt.mirror:
            publish(OUT / key, dest / key)
        return key

    def prompt(c):
        s = c["text"]
        if c["lang"] == "en":
            s = {
                "i": "I",
                "ok": "OK",
                "tv": "TV",
                "uk": "UK",
                "usa": "USA",
                "t-shirt": "T-shirt",
                "cd": "CD",
                "dvd": "DVD",
                "pe": "P.E.",
                "ai": "AI",
                "diy": "D.I.Y.",
                "bc": "B.C.",
                "ce": "C.E.",
                "bce": "B.C.E.",
                "a m": "A.M.",
                "p m": "P.M.",
                "a an": "a, an",
                "mr": "Mister",
                "ms": "Miz",
                "mrs": "Missus",
                "sec": "second",
                "x-ray": "X-ray",
            }.get(s, s)
            return s.rstrip(".") + "."
        return s.replace("，.", "，").rstrip("。") + "。"

    start = time.monotonic()
    initial = len(done)

    def split_gloss(item):
        # Long dictionary entries may run past a single utterance's token limit.
        # Break on sense boundaries, then join the results under the same word ID.
        if item["lang"] != "zh" or len(item["text"]) <= 26:
            return [item]
        pieces = []
        for sense in item["text"].split("，"):
            if pieces and len(pieces[-1]) + len(sense) < 17:
                pieces[-1] += "，" + sense
            else:
                pieces.append(sense)
        return [{**item, "text": text} for text in pieces if text]

    def batch(items, attempt=0):
        if not items:
            return
        lang = items[0]["lang"]
        parts = [split_gloss(c) for c in items]
        jobs = [part for group in parts for part in group]
        tokenCap = min(240, max([42] + [len(c["text"]) * (6 if lang == "zh" else 2) + 28 for c in jobs]))
        mx.random.seed(int(items[0]["id"][:7], 16) + attempt)
        texts = [prompt(c) for c in jobs]
        decoded = {}
        waves = []
        for r in model.batch_generate(
            texts=texts,
            ref_audio=ref,
            ref_text=opt.ref_text,
            lang_code="chinese" if lang == "zh" else "english",
            temperature=0.65 if not attempt else 0.78,
            max_tokens=tokenCap,
        ):
            if r.token_count >= tokenCap - 1:
                continue
            decoded[r.sequence_idx] = np.array(r.audio.astype(mx.float32)).reshape(-1)
        offset = 0
        for item, group in zip(items, parts):
            values = [decoded.get(i) for i in range(offset, offset + len(group))]
            offset += len(group)
            if values and all(v is not None and len(v) >= 0.22 * SR for v in values):
                waves.append((item, np.concatenate(values)))
        for key in pool.map(encode, waves):
            if key:
                done.add(key)
        mx.clear_cache()
        save_index(clips, first, done, opt.mirror)
        n = len(done) - initial
        print(
            time.strftime("%F %T"),
            len(done),
            "/",
            len(clips),
            lang,
            "%.2f s/clip" % ((time.monotonic() - start) / max(n, 1)),
            round(mx.get_peak_memory() / 1e9, 2),
            "GB",
            texts[0],
            flush=True,
        )
        if opt.limit and n >= opt.limit:
            raise SystemExit(0)
        bad = [c for c in items if name(c) not in done]
        if bad and attempt < 2:
            for c in bad:
                batch([c], attempt + 1)
        elif bad:
            print("RETRY", bad)

    pending = [c for c in clips if name(c) not in done]
    firstkeys = {l + "/" + w["keys"][l] + ".mp3" for w in first for l in ["en", "zh"]}
    with ThreadPoolExecutor(3) as pool:
        for selected in (True, False):
            todo = [c for c in pending if (name(c) in firstkeys) == selected]
            window = opt.batch * 8
            for j in range(0, len(todo), window):
                chunk = todo[j : j + window]
                for lang in ["en", "zh"]:
                    rows = [r for r in chunk if r["lang"] == lang]
                    if not selected:
                        rows.sort(key=lambda c: len(c["text"]))
                    while rows:
                        # Keep long glosses in smaller batches on 8 GB Macs.
                        size = opt.batch
                        if lang == "zh" and len(rows[0]["text"]) > 13:
                            size = min(size, 8)
                        if len(rows) < 2 * size and len(rows) > size:
                            size = (len(rows) + 1) // 2
                        if lang == "zh":
                            # Run multi-sense inputs separately from single utterances.
                            long_at = next(
                                (i for i, c in enumerate(rows[:size]) if len(c["text"]) > 26), size
                            )
                            size = max(1, long_at)
                        batch(rows[:size])
                        rows = rows[size:]
    if len(done) < len(clips):
        raise SystemExit("Missing clips; rerun to retry")
    print("Complete", len(done))


if __name__ == "__main__":
    opt = config()
    WORK.mkdir(exist_ok=True, parents=True)
    guard = (WORK / "lock").open("w")
    fcntl.flock(guard, fcntl.LOCK_EX | fcntl.LOCK_NB)
    sys.path.insert(0, str(opt.engine))
    render(opt)
