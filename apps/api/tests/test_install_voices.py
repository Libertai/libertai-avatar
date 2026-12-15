import hashlib

import httpx
import pytest

from apps.api import install_voices


def test_install_verifies_download_and_keeps_existing_files(monkeypatch, tmp_path):
    tmp_path = tmp_path / "voices"
    tmp_path.mkdir()
    monkeypatch.setattr(install_voices, "VOICES_DIR", tmp_path)
    name = "en_US-amy-medium.onnx"
    digest = hashlib.sha256(b"voice").hexdigest()
    requests = []

    def download(request):
        requests.append(request.url.path)
        return httpx.Response(200, content=b"voice")

    with httpx.Client(transport=httpx.MockTransport(download)) as client:
        with pytest.raises(ValueError, match="Checksum"):
            install_voices.install(client, name, "wrong")
        assert not list(tmp_path.iterdir())
        install_voices.install(client, name, digest)
        assert requests[-1].endswith("/en/en_US/amy/medium/en_US-amy-medium.onnx")
        install_voices.install(client, name, digest)
        with pytest.raises(ValueError, match="Keeping your file"):
            install_voices.install(client, name, "different")
        assert len(requests) == 2
        assert (tmp_path / name).read_bytes() == b"voice"
