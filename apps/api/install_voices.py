"""Install the optional Piper demo voices. Run with python -m apps.api.install_voices."""

import hashlib
from pathlib import Path
from tempfile import NamedTemporaryFile

import httpx

from apps.api.tts import VOICES_DIR

BASE = "https://huggingface.co/rhasspy/piper-voices/resolve/main"
CHECKSUMS = {
    "en_US-amy-medium.onnx": "cf9ccdec59f05adee47173f6fb4d89e8b0c5f30c178748d2572fe4efd1d2724c",
    "en_US-amy-medium.onnx.json": "27490c2197e3e7b566b051fc0b1dae21200e72b44c209731419effdbbe0789e5",
    "en_US-lessac-high.onnx": "4cabf7c3a638017137f34a1516522032d4fe3f38228a843cc9b764ddcbcd9e09",
    "en_US-lessac-high.onnx.json": "db42b97d9859f257bc1561b8ed980e7fb2398402050a74ddd6cbec931a92412f",
    "en_US-ryan-high.onnx": "b3990d7606e183ec8dbfba70a4607074f162de1a0c412e0180d1ff60bb154eca",
    "en_US-ryan-high.onnx.json": "c6d3b98f08315cb4bebf0d49d50fc4ff491b503c64b940cd3d5ca28543b48011",
    "fr_FR-siwis-medium.onnx": "b1d946fd68d0347155fa59bce0a018924abbef3c1561181db45ca463d83963ef",
    "fr_FR-siwis-medium.onnx.json": "3b3efdbcdcae930c40d8255527170ec5c87bf05e510b67f53d75fd028df40f43",
}


def install(client: httpx.Client, name: str, expected: str) -> None:
    target = VOICES_DIR / name
    if target.exists():
        with target.open("rb") as file:
            if hashlib.file_digest(file, "sha256").hexdigest() != expected:
                raise ValueError(f"{target} differs from the demo version. Keeping your file.")
        return

    language, speaker, quality = name.split(".")[0].split("-")
    url = f"{BASE}/{language[:2]}/{language}/{speaker}/{quality}/{name}"
    print(f"Downloading {name}")
    digest = hashlib.sha256()
    with NamedTemporaryFile(dir=VOICES_DIR, delete=False) as file:
        temporary = Path(file.name)
        try:
            with client.stream("GET", url) as response:
                response.raise_for_status()
                for chunk in response.iter_bytes():
                    digest.update(chunk)
                    file.write(chunk)
            if digest.hexdigest() != expected:
                raise ValueError(f"Checksum mismatch for {name}.")
            file.close()
            temporary.rename(target)
        finally:
            temporary.unlink(missing_ok=True)


if __name__ == "__main__":
    VOICES_DIR.mkdir(parents=True, exist_ok=True)
    with httpx.Client(follow_redirects=True, timeout=120) as client:
        for filename, checksum in CHECKSUMS.items():
            install(client, filename, checksum)
    print(f"Demo voices ready in {VOICES_DIR}")
