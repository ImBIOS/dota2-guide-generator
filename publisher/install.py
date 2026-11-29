"""Install the native guides from the latest support-guide GitHub Release."""

import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from urllib.request import Request, urlopen
from zipfile import BadZipFile, ZipFile

RELEASE = "https://github.com/ImBIOS/dota2-guide-generator/releases/latest/download/dota2-support-guides.zip"
BUILD = re.compile(r"builds/([a-z0-9_]+)_([0-9]+)\.build")
ZERO = "0x0000000000000000"
MAX_BYTES = 30 * 1024 * 1024
TOKEN = re.compile(rb'\s*("(?:[^"\\]|\\["\\])*"|[{}])')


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


def native_fields(content):
    tokens = []
    offset = 0
    while offset < len(content):
        match = TOKEN.match(content, offset)
        if not match:
            if content[offset:].strip():
                raise ValueError("Invalid KeyValues token.")
            break
        tokens.append(match[1])
        offset = match.end()
    stream = iter(tokens)

    def string(token):
        if token is None or not token.startswith(b'"'):
            raise ValueError("Expected a quoted KeyValues string.")
        return re.sub(rb'\\(["\\])', rb'\1', token[1:-1]).decode()

    def block(depth=0):
        if depth > 15:
            raise ValueError("KeyValues nesting is too deep.")
        entries = []
        for key in stream:
            if key == b"}":
                return entries
            key = string(key)
            value = next(stream, None)
            entries.append((key, block(depth + 1) if value == b"{" else string(value)))
        raise ValueError("Unclosed KeyValues block.")

    if next(stream, None) != b'"guidedata"' or next(stream, None) != b"{":
        raise ValueError("Expected a native Dota guide root.")
    entries = block()
    fields = dict(entries)
    if len(fields) != len(entries) or next(stream, None) is not None:
        raise ValueError("Duplicate or trailing KeyValues root fields.")
    return fields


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
        patch = manifest.get("patch")
        if not isinstance(patch, str) or not re.fullmatch(r"\d+\.\d+[a-z]?", patch):
            raise ValueError("Missing or malformed patch in guide manifest.")
        missing = manifest.get("missing")
        if not isinstance(missing, list) or manifest.get("requested") != len(manifest["guides"]) + len(missing):
            raise ValueError("Manifest coverage totals disagree.")
        pending = {}
        roles = set()
        for entry in manifest["guides"]:
            name = entry["build"]
            path = BUILD.fullmatch(name) if isinstance(name, str) else None
            role = (entry["heroId"], entry["position"])
            if not path or name in pending or role in roles or role[1] not in (4, 5):
                raise ValueError(f"Invalid or duplicate guide in manifest: {name!r}")
            data = archive.read(name)
            fields = native_fields(data)
            if (any(fields.get(key) != ZERO for key in ("AssociatedWorkshopItemID", "OriginalCreatorID", "TimePublished"))
                or fields.get("Hero") != path[1]
                or fields.get("GameplayVersion") != patch
                or not isinstance(fields.get("ItemBuild"), list)
                or not isinstance(fields.get("Title"), str)
                or f"| Pos {role[1]} " not in fields["Title"]):
                raise ValueError(f"Expected an unpublished native Dota guide for this release: {name}")
            roles.add(role)
            pending[name] = data
        return patch, pending, manifest.get("fullRoster") is True


def atomic_write(target, data):
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as temp:
        temporary_path = Path(temp.name)
        try:
            temp.write(data)
            temp.close()
            os.replace(temporary_path, target)
        finally:
            temporary_path.unlink(missing_ok=True)


def install(zip_path, account, dry_run):
    patch, builds, full_roster = release_builds(zip_path)
    destination = account / "570/remote/guides"
    state_dir = account / "570/dota2-guide-generator"
    state = state_dir / "installed.json"
    managed = json.loads(state.read_text(encoding="utf-8")) if state.is_file() else {}
    if not isinstance(managed, dict):
        raise ValueError(f"Invalid installer state: {state}")
    incoming = {Path(name).name: data for name, data in builds.items()}
    pending = []
    archive = []
    preserved = []
    names = incoming.keys() | managed.keys() if full_roster else incoming.keys()
    for name in sorted(names):
        if not BUILD.fullmatch("builds/" + name):
            raise ValueError(f"Invalid installed guide path: {name}")
        target = destination / name
        if target.is_symlink():
            raise ValueError(f"Guide path is a symbolic link: {target}")
        data = incoming.get(name)
        current = target.read_bytes() if target.exists() else None
        previous = managed.get(name)
        digest = sha256(current).hexdigest() if current is not None else None
        if current is not None and current != data and digest != previous:
            preserved.append(name)
            continue
        if data is None:
            if current is not None:
                archived = state_dir / "archive" / f"{target.stem}.{digest}.build"
                archive.append((target, archived))
            managed.pop(name, None)
            continue
        if current != data:
            pending.append((target, data))
        managed[name] = sha256(data).hexdigest()

    if not dry_run:
        if pending:
            destination.mkdir(parents=True, exist_ok=True)
            for target, data in pending:
                atomic_write(target, data)
        if archive:
            (state_dir / "archive").mkdir(parents=True, exist_ok=True)
            for target, archived in archive:
                os.replace(target, archived)
        state_dir.mkdir(parents=True, exist_ok=True)
        atomic_write(state, (json.dumps(managed, indent=2) + "\n").encode())

    return patch, len(pending), len(archive), preserved, destination


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--zip", type=Path, help="Use an already downloaded release ZIP.")
    parser.add_argument("--steam-root", type=Path, help="Steam directory containing userdata.")
    parser.add_argument("--account", help="Numeric account directory under userdata.")
    parser.add_argument("--dry-run", action="store_true", help="Check the release and show what would change.")
    args = parser.parse_args()
    account = account_directory(steam_root(args.steam_root), args.account)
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
        patch, written, archived, preserved, destination = install(zip_path, account, args.dry_run)
    print(f"{'Would install' if args.dry_run else 'Installed'} {written} patch {patch} guides in {destination}")
    if archived:
        print(f"{'Would archive' if args.dry_run else 'Archived'} {archived} unchanged guides absent from the release.")
    for name in preserved:
        print(f"Preserved edited, published, or unmanaged guide {name}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, AttributeError, BadZipFile) as error:
        sys.exit(str(error))
