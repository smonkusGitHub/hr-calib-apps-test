"""Package the current review runtime without uploaded extracts or local data."""
import argparse
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def package(destination: Path):
    if not (ROOT / "frontend/dist/index.html").is_file():
        raise ValueError("Build the frontend before packaging")
    paths = {ROOT / name for name in ("backend/requirements.txt", "backend/alembic.ini", "backend/app/theme_defaults.json",
             "scripts/run_review_azure.py", "startup-review-azure.sh")}
    for directory in ("backend/app", "backend/migrations", "frontend/dist"):
        for path in (ROOT / directory).rglob("*"):
            if path.is_symlink():
                raise ValueError("Review runtime must not contain symlinks")
            if not path.is_file() or any(p.startswith(".") or p == "__pycache__"
                                        for p in path.relative_to(ROOT).parts):
                continue
            if directory != "frontend/dist" and path.suffix not in {".py", ".mako"}:
                continue
            if path.suffix.lower() in {".csv", ".xlsx", ".db", ".sqlite", ".pem", ".key", ".zip"}:
                continue
            paths.add(path)
    if any(p.is_symlink() or not p.resolve().is_relative_to(ROOT) or not p.is_file() for p in paths):
        raise ValueError("Review runtime files must exist inside the repository")
    destination = destination.resolve()
    if destination in paths:
        raise ValueError("Output must not overwrite a runtime file")
    destination.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(destination, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(paths):
            name = path.relative_to(ROOT).as_posix()
            if path.suffix == ".sh":
                archive.writestr(name, path.read_bytes().replace(b"\r\n", b"\n"))
            else:
                archive.write(path, name)
        archive.write(ROOT / "backend/requirements.txt", "requirements.txt")
    print(f"Created PostgreSQL review package: {destination} ({len(paths) + 1} files)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    package(parser.parse_args().output)
