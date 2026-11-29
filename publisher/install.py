"""Install the native guides from the latest support-guide GitHub Release."""

import argparse
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from urllib.request import Request, urlopen
from zipfile import ZipFile

RELEASE = "https://github.com/ImBIOS/dota2-guide-generator/releases/latest/download/dota2-support-guides.zip"
BUILD = re.compile(r"builds/[a-z0-9_]+_[0-9]+\.build")
ZERO = "0x0000000000000000"
MAX_BYTES = 30 * 1024 * 1024


def steam_root(explicit):
    if explicit:
        return explicit.expanduser().resolve(strict=True)
    home = Path.home()
    guesses = [
        home / ".local/share/Steam",
        home / ".steam/steam",
        home / ".var/app/com.valvesoftware.Steam/.local/share/Steam",
        home / "Library/Application Support/Steam",
    ]
    if sys.platform == "win32":
        import winreg

        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam") as key:
                guesses.insert(0, Path(winreg.QueryValueEx(key, "SteamPath")[0]))
        except OSError:
            pass
    roots = {path.resolve() for path in guesses if (path / "userdata").is_dir()}
    if len(roots) != 1:
        raise ValueError("Specify --steam-root. Detected: " + ", ".join(map(str, sorted(roots))))
    return roots.pop()


def account_directory(root, account):
    userdata = root / "userdata"
    if account:
        if not account.isascii() or not account.isdecimal():
            raise ValueError("--account must be the numeric Steam userdata folder name.")
        path = userdata / account
        if not path.is_dir():
            raise ValueError(f"Account folder does not exist: {path}")
        return path
    accounts = sorted(p for p in userdata.iterdir() if p.name.isdecimal() and (p / "570").is_dir())
    if len(accounts) != 1:
        raise ValueError("Specify --account. Detected: " + ", ".join(p.name for p in accounts))
    return accounts[0]


def workshop_id(content):
    match = re.search(rb'^\s*"AssociatedWorkshopItemID"\s+"(0x[0-9A-Fa-f]{16})"', content, re.M)
    if not match:
        raise ValueError("Missing or malformed Workshop metadata.")
    return match[1].decode().upper()


def release_builds(zip_path):
    with ZipFile(zip_path) as archive:
        members = archive.infolist()
        if len({m.filename for m in members}) != len(members):
            raise ValueError("Release ZIP contains duplicate paths.")
        if sum(member.file_size for member in members) > MAX_BYTES:
            raise ValueError("Release ZIP exceeds the uncompressed size limit.")
        manifest = json.loads(archive.read("manifest.json"))
        if manifest.get("schemaVersion") != 1 or not manifest.get("guides"):
            raise ValueError("Expected a nonempty guide manifest with schemaVersion 1.")
        pending = {}
        for entry in manifest["guides"]:
            name = entry["build"]
            if not isinstance(name, str) or not BUILD.fullmatch(name) or name in pending:
                raise ValueError(f"Invalid guide path in manifest: {name!r}")
            data = archive.read(name)
            if not data.startswith(b'"guidedata"') or workshop_id(data) != ZERO.upper():
                raise ValueError(f"Expected an unpublished native Dota guide: {name}")
            pending[name] = data
        return pending


def install(zip_path, destination, dry_run):
    builds = release_builds(zip_path)
    written = 0
    preserved = []
    for relative, data in builds.items():
        target = destination / Path(relative).name
        if target.is_symlink():
            raise ValueError(f"Guide path is a symbolic link: {target}")
        if target.exists():
            current = target.read_bytes()
            if current == data:
                continue
            if workshop_id(current) != ZERO.upper():
                preserved.append(target.name)
                continue
        written += 1
        if dry_run:
            continue
        destination.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=destination, delete=False) as temp:
            temporary_path = Path(temp.name)
            try:
                temp.write(data)
                temp.close()
                os.replace(temporary_path, target)
            finally:
                temporary_path.unlink(missing_ok=True)
    return written, preserved


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--zip", type=Path, help="Use an already downloaded release ZIP.")
    parser.add_argument("--steam-root", type=Path, help="Steam directory containing userdata.")
    parser.add_argument("--account", help="Numeric account directory under userdata.")
    parser.add_argument("--dry-run", action="store_true", help="Check the release and show what would change.")
    args = parser.parse_args()
    destination = account_directory(steam_root(args.steam_root), args.account) / "570/remote/guides"
    with tempfile.TemporaryDirectory() as directory:
        zip_path = args.zip
        if zip_path is None:
            zip_path = Path(directory) / "guides.zip"
            request = Request(RELEASE, headers={"User-Agent": "dota2-guide-generator"})
            with urlopen(request, timeout=60) as response:
                data = response.read(MAX_BYTES + 1)
            if len(data) > MAX_BYTES:
                raise ValueError("Release download exceeds the size limit.")
            zip_path.write_bytes(data)
        written, preserved = install(zip_path, destination, args.dry_run)
    print(f"{'Would install' if args.dry_run else 'Installed'} {written} guides in {destination}")
    for name in preserved:
        print(f"Preserved published guide {name}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError) as error:
        sys.exit(str(error))
