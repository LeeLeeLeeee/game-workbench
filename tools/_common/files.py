"""File operations shared by asset production tools."""
import hashlib
from io import BytesIO
from pathlib import Path
from tempfile import NamedTemporaryFile


def sha256_file(path):
    with Path(path).open("rb") as stream:
        digest = hashlib.sha256()
        for block in iter(lambda: stream.read(65536), b""):
            digest.update(block)
        return digest.hexdigest()


def replace_bytes(path, content):
    path = Path(path)
    with NamedTemporaryFile(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp", delete=False) as temp:
        staged = Path(temp.name)
        try:
            temp.write(content)
            temp.close()
            staged.replace(path)
        finally:
            staged.unlink(missing_ok=True)


def png_bytes(image):
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def write_png_atomic(path, image):
    replace_bytes(path, png_bytes(image))
