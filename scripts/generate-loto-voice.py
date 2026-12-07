"""Generate the Lô tô audio with VieNeu-TTS and FFmpeg (build time only).

Install vieneu==3.3.0 and imageio-ffmpeg==0.6.0 in a virtual environment.
The first run downloads the VieNeu-TTS v3 Turbo speech model.
Model cards and attribution: public/loto-voice/v2/NOTICE.txt
If replacing a published bank, version its URL and deploy matching SQL durations.
"""

import argparse
import json
from pathlib import Path
import subprocess
import tempfile
import wave

import imageio_ffmpeg
import numpy as np
from vieneu import Vieneu


ROOT = Path(__file__).resolve().parent.parent
ASSET_PATH = ROOT / "public" / "loto-voice" / "v2"
MANIFEST = ROOT / "src" / "tet-games" / "voice-clips-v2.json"
SPEAKERS = ("Adam", "Thái Sơn", "Đức Trí", "Minh Triết", "Mỹ Duyên", "Thục Đoan", "Kim Thanh", "Thùy Dung")
WORDS = ("", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín", "mười")


def call_text(number):
    if number < 10:
        return f"Con không {WORDS[number]}!"
    if number == 10:
        return f"Con số {WORDS[number]}!"
    tens, units = divmod(number, 10)
    head = "mười" if tens == 1 else f"{WORDS[tens]} mươi"
    tail = {1: "mốt" if tens > 1 else "một", 5: "lăm"}.get(units, WORDS[units])
    return f"Con {head}{' ' + tail if tail else ''}!"


def lines_to_read():
    return [
        *(call_text(number) for number in range(1, 51)),
        "Con số gì đây?",
        *(f"Con {digit} gì đây?" for digit in ("không", "mười", "hai", "ba", "bốn")),
        "Con số gì đây, cờ ra mà con mấy?",
    ]


def render_clip(tts, speaker, text, sample_rate):
    audio = np.asarray(tts.infer(text, voice=speaker), dtype=np.float32).reshape(-1)
    block = sample_rate // 100
    levels = np.sqrt(np.mean(np.square(audio[:len(audio) // block * block].reshape(-1, block)), axis=1))
    audible = np.flatnonzero(levels > 0.004)
    if not len(audible):
        raise ValueError(f"Empty voice clip for voice {speaker}: {text}")
    start = max(0, (audible[0] - 4) * block)
    end = min(len(audio), (audible[-1] + 8) * block)
    clip = audio[start:end].copy()
    peak = np.max(np.abs(clip))
    clip *= min(0.82 / peak, 2)
    ramp = np.linspace(0, 1, block)
    clip[:block] *= ramp
    clip[-block:] *= ramp[::-1]
    return clip


def generate(model, selected_bank):
    ASSET_PATH.mkdir(parents=True, exist_ok=True)
    manifest = ([None] * len(SPEAKERS) if selected_bank is None
                else json.loads(MANIFEST.read_text(encoding="utf-8")))
    tts = Vieneu(mode="v3turbo", backbone_repo=model, backbone_device="cpu", precision="fp32")
    sample_rate = tts.sample_rate
    for speaker in SPEAKERS:
        tts.get_preset_voice(speaker)
    with tempfile.TemporaryDirectory() as tmp:
        pcm_path = Path(tmp) / "voice-bank.wav"
        for bank, speaker in enumerate(SPEAKERS):
            if selected_bank is not None and bank != selected_bank:
                continue
            table = []
            offset = 0
            with wave.open(str(pcm_path), "wb") as wav:
                wav.setparams((1, 2, sample_rate, 0, "NONE", "not compressed"))
                for index, text in enumerate(lines_to_read()):
                    offset_ms = round(1000 * offset / sample_rate)
                    maximum_ms = 2800 if index < 50 else 5000
                    for _ in range(4):
                        clip = render_clip(tts, speaker, text, sample_rate)
                        duration_ms = round(1000 * len(clip) / sample_rate)
                        if 420 <= duration_ms <= maximum_ms:
                            break
                    else:
                        raise ValueError(f"Unexpected duration for voice {bank}: {text} ({duration_ms} ms)")
                    table.append([offset_ms, duration_ms])
                    wav.writeframes((clip * 32767).astype("<i2").tobytes())
                    wav.writeframes(bytes(2 * (sample_rate // 5)))
                    offset += len(clip) + sample_rate // 5
            subprocess.run([
                imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-v", "error", "-i", str(pcm_path),
                "-ar", "24000", "-codec:a", "libmp3lame", "-b:a", "48k", str(ASSET_PATH / f"{bank}.mp3"),
            ], check=True)
            manifest[bank] = table
            print(f"Finished voice {bank + 1}: {len(table)} clips", flush=True)
    lines = [json.dumps(table, separators=(", ", ": ")) for table in manifest]
    MANIFEST.write_text("[\n  " + ",\n  ".join(lines) + "\n]\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", default="pnnbao-ump/VieNeu-TTS-v3-Turbo", help="VieNeu model repository or local folder")
    parser.add_argument("--bank", type=int, choices=range(8), help="Replace one voice in the existing manifest")
    args = parser.parse_args()
    generate(args.model, args.bank)
