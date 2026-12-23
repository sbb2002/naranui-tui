"""Fetch the pinned Herdr Core and build the Windows x64 package.

    python scripts/package.py vendor   download, verify and unpack into vendor/herdr-core
    python scripts/package.py build    vendor, then write dist/NARANUI-<version>-win-x64.zip

The same inputs give a byte-identical zip: sorted entries, fixed timestamps, no local paths.
"""
import hashlib
import io
import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VENDOR = ROOT / "vendor" / "herdr-core"
VERSION = "0.1.23"
URL = f"https://releases.herdr.dev/core/{VERSION}/herdr-core-windows-x86_64.zip"
# From https://releases.herdr.dev/core/0.1.23/manifest.json
ARCHIVE = "453e31fdb4827b087ae0e8e596e73882fe66be0d6c9e9d27afe4a90f8b31d723"
FILES = {
    "herdr-core.exe": "8694237ae5e205e4c625aa1dbb8d3eb232f4d14e8b718ef7015f276c53d0a50a",
    "conpty/conpty.dll": "39fba2713e2495117b1591ae8c32a3b904bea7aa66069cf7815e2844c76d75d8",
    "conpty/x64/OpenConsole.exe": "b7fd936c2668b87b9ecf7b3366dc6568afc1c6f981874cba3e955a1c35cf8160",
    "LICENSE": "1eb85fc97224598dad1852b5d6483bbcf0aa8608790dcc657a5a2a761ae9c8c6",
    "THIRD-PARTY-NOTICES/herdr-core.txt": "1a4339a63739a1f8711dfd23b9744f7e6e892edb9d59addeeca8cd8ac2ce40b0",
    "THIRD-PARTY-NOTICES/Microsoft.Windows.Console.ConPTY-LICENSE.txt": "5d177f23ecfeb0ea8e050b6a5a16355e1ae9a0b286436ca8f83ed08b3795be6b",
    "THIRD-PARTY-NOTICES/Microsoft.Windows.Console.ConPTY-NOTICE.md": "e7fbaadee6ab20c28b87730a510ee5f5815d8fb4bd88d1d54d282dc2a74c0726",
}
RUNTIME = ["@lydell/node-pty", "@lydell/node-pty-win32-x64", "@xterm/xterm", "@xterm/addon-fit"]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def intact(folder):
    return all((folder / name).is_file() and digest((folder / name).read_bytes()) == want
               for name, want in FILES.items())


def vendor():
    if intact(VENDOR):
        return
    print(f"Herdr Core {VERSION}: {URL}", flush=True)
    # curl.exe ships with Windows and is what the official installer uses.
    data = subprocess.run(["curl.exe", "-fsSL", "--proto", "=https", "--max-time", "120", URL],
                          check=True, capture_output=True).stdout
    if digest(data) != ARCHIVE:
        raise SystemExit("Herdr Core archive does not match the pinned SHA-256")
    # Unpack beside the target and move it into place whole. Only listed files are written.
    fresh = VENDOR.with_name("herdr-core.new")
    shutil.rmtree(fresh, ignore_errors=True)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        for name in FILES:
            (fresh / name).parent.mkdir(parents=True, exist_ok=True)
            (fresh / name).write_bytes(archive.read(name))
    if not intact(fresh):
        raise SystemExit("Herdr Core files do not match the pinned SHA-256")
    if VENDOR.exists():
        shutil.rmtree(VENDOR)
    fresh.rename(VENDOR)


def contents():
    """Yield (path in the package, file on disk)."""
    electron = ROOT / "node_modules" / "electron" / "dist"
    for file in electron.rglob("*"):
        name = file.relative_to(electron).as_posix()
        if file.is_file() and name != "resources/default_app.asar":
            yield {"electron.exe": "NARANUI.exe", "LICENSE": "LICENSE.electron.txt"}.get(name, name), file
    app = "resources/app/"
    trees = ["workspace", "prototypes/neon", *("node_modules/" + name for name in RUNTIME)]
    for tree in trees:
        for file in (ROOT / tree).rglob("*"):
            if file.is_file() and "__pycache__" not in file.parts:
                yield app + file.relative_to(ROOT).as_posix(), file
    for name in FILES:
        yield app + "vendor/herdr-core/" + name, VENDOR / name
    for name in ("package.json", "AGENTS.md", "docs/04-messaging.md", "src/explorer.py"):
        yield app + name, ROOT / name
    yield "THIRD-PARTY-NOTICES.md", ROOT / "docs" / "THIRD-PARTY-NOTICES.md"
    yield "README.md", ROOT / "docs" / "05-distribution.md"


def build():
    version = json.loads((ROOT / "package.json").read_text("utf-8"))["version"]
    target = ROOT / "dist" / f"NARANUI-{version}-win-x64.zip"
    target.parent.mkdir(exist_ok=True)
    files = {name: file.read_bytes() for name, file in contents()}
    files["SHA256SUMS"] = "".join(f"{digest(files[name])}  {name}\n" for name in sorted(files)).encode()
    top = target.stem + "/"
    with zipfile.ZipFile(target, "w") as archive:
        for name in sorted(files):
            info = zipfile.ZipInfo(top + name, (2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 0
            archive.writestr(info, files[name], compresslevel=6)
    print(json.dumps({"package": target.relative_to(ROOT).as_posix(), "bytes": target.stat().st_size,
                      "files": len(files), "sha256": digest(target.read_bytes())}))


if __name__ == "__main__":
    action = sys.argv[1] if len(sys.argv) == 2 else ""
    if action not in ("vendor", "build"):
        raise SystemExit(__doc__)
    vendor()
    if action == "build":
        build()
