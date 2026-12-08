"""Build the CPA App Service payload from an explicit runtime-file allowlist.

Build frontend/dist first. This script packages code; it makes no Azure changes.
Pass --python-packages with a `pip install --target` directory to ship pre-built
dependencies under python_packages/, so App Service does not run pip at deploy time.
"""
import argparse
from pathlib import Path
import zipfile

VENDOR_PREFIX = "python_packages"


def vendored_files(vendor: Path) -> dict[str, Path]:
    """Map archive names to files from a pip --target directory."""
    vendor = vendor.resolve()
    if not vendor.is_dir():
        raise ValueError(f"Python packages directory not found: {vendor}")
    if not any(vendor.glob("*.dist-info")):
        raise ValueError("Python packages directory has no installed distributions; run pip install --target first")
    files: dict[str, Path] = {}
    for path in vendor.rglob("*"):
        if path.is_symlink():
            raise ValueError("Python packages must not contain symlinks")
        relative = path.relative_to(vendor)
        if not path.is_file() or "__pycache__" in relative.parts or path.suffix == ".pyc":
            continue
        files[f"{VENDOR_PREFIX}/{relative.as_posix()}"] = path
    return files


def create_package(root: Path, output: Path, vendor: Path | None = None) -> list[str]:
    root = root.resolve()
    required = ["requirements.txt", "backend/requirements.txt", "backend/alembic.ini",
                "backend/app/main.py", "backend/app/theme_defaults.json", "startup.sh", "startup-company-azure.sh", "frontend/dist/index.html"]
    for relative in required:
        if not (root / relative).is_file():
            raise ValueError(f"Missing runtime file: {relative}. Build the frontend before packaging.")
    if not (root / "frontend/dist/assets").is_dir():
        raise ValueError("Missing frontend/dist/assets. Build the frontend before packaging.")
    paths = {root / name for name in required}
    for relative in ("backend/app", "backend/migrations", "frontend/dist"):
        for path in (root / relative).rglob("*"):
            if path.is_symlink():
                raise ValueError("Runtime payload must not contain symlinks")
            if not path.is_file() or any(part.startswith(".") or part == "__pycache__"
                                         for part in path.relative_to(root).parts):
                continue
            if relative != "frontend/dist" and path.suffix not in {".py", ".mako"}:
                continue
            if path.suffix.lower() in {".csv", ".xlsx", ".xls", ".xlsm", ".db", ".sqlite", ".sqlite3", ".pem", ".key", ".pfx", ".zip"}:
                continue
            paths.add(path)
    if any(path.is_symlink() or not path.resolve().is_relative_to(root) for path in paths):
        raise ValueError("Runtime files must stay inside the repository")
    output = output.resolve()
    if output in paths:
        raise ValueError("Package output must not overwrite a runtime file")
    sources = {path.relative_to(root).as_posix(): path for path in paths}
    if vendor is not None:
        packages = vendored_files(vendor)
        if output in packages.values():
            raise ValueError("Package output must not overwrite a vendored file")
        sources.update(packages)
    names = sorted(sources)
    output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for name in names:
            if name.endswith(".sh") and not name.startswith(f"{VENDOR_PREFIX}/"):
                archive.writestr(name, sources[name].read_bytes().replace(b"\r\n", b"\n"))
            else:
                archive.write(sources[name], name)
    return names


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--python-packages", type=Path,
                        help="pip --target directory to ship as python_packages/ (Linux, Python 3.12)")
    args = parser.parse_args()
    try:
        names = create_package(Path(__file__).resolve().parents[1], args.output, args.python_packages)
    except ValueError as error:
        parser.exit(1, f"Packaging failed: {error}\n")
    print(f"Packaged {len(names)} runtime files to {args.output}")


if __name__ == "__main__":
    main()
