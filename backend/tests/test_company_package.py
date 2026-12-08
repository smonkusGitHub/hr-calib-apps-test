import importlib.util
from pathlib import Path
import zipfile
import os
import subprocess

import pytest

_spec = importlib.util.spec_from_file_location("company_package", Path(__file__).resolve().parents[2] / "scripts/package-company-azure.py")
_module = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_module)


def project(tmp_path):
    root = tmp_path / "repo"
    for name in ["requirements.txt", "backend/requirements.txt", "backend/alembic.ini",
                 "backend/app/main.py", "backend/app/theme_defaults.json", "backend/app/bootstrap_admin.py", "backend/migrations/versions/0001.py",
                 "startup.sh", "startup-company-azure.sh", "frontend/dist/index.html", "frontend/dist/assets/app.js"]:
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("runtime")
    for name in [".env", "backend/.env", "Workforce.xlsx", "extract.csv", "backend/data/pilot.sqlite",
                 "backend/pilot_samples/pdp.csv", "backend/app/__pycache__/main.pyc", "backend/app/key.pem",
                 "frontend/dist/.env", "frontend/dist/extract.xlsx", "frontend/dist/database.sqlite",
                 "scripts/deploy-prototype-azure.sh", ".github/workflows/deploy-azure.yml"]:
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("must not ship")
    return root


def test_company_payload_contains_runtime_without_extracts_secrets_or_old_deployment(tmp_path):
    root = project(tmp_path)
    output = tmp_path / "app.zip"
    names = _module.create_package(root, output)
    with zipfile.ZipFile(output) as archive:
        assert sorted(archive.namelist()) == names
        assert "backend/app/bootstrap_admin.py" in names
        assert "backend/app/theme_defaults.json" in names
        assert "startup-company-azure.sh" in names
        assert "backend/migrations/versions/0001.py" in names
        assert "frontend/dist/assets/app.js" in names
        assert not any("must not ship" in archive.read(name).decode() for name in names)


def test_company_payload_requires_a_frontend_build(tmp_path):
    root = project(tmp_path)
    (root / "frontend/dist/index.html").unlink()
    with pytest.raises(ValueError, match="Build the frontend"):
        _module.create_package(root, tmp_path / "app.zip")


@pytest.mark.parametrize("profile", ["company", "review"])
def test_azure_packages_normalize_windows_shell_line_endings(tmp_path, monkeypatch, profile):
    root = project(tmp_path)
    startup = "startup-company-azure.sh" if profile == "company" else "startup-review-azure.sh"
    original = b'#!/usr/bin/env bash\r\nset -euo pipefail\r\necho ready\r\n'
    (root / startup).write_bytes(original)
    output = tmp_path / "app.zip"
    if profile == "company":
        _module.create_package(root, output)
    else:
        spec = importlib.util.spec_from_file_location("review_package", Path(__file__).resolve().parents[2] / "scripts/package-review-azure.py")
        review = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(review)
        monkeypatch.setattr(review, "ROOT", root)
        for name in ["scripts/run_review_azure.py"]:
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("fixture")
        review.package(output)
    with zipfile.ZipFile(output) as archive:
        assert archive.read(startup) == original.replace(b"\r\n", b"\n")
        assert not any(name.endswith((".csv", ".xlsx")) for name in archive.namelist())
    assert (root / startup).read_bytes() == original


def test_company_payload_rejects_external_runtime_symlinks(tmp_path):
    root = project(tmp_path)
    external = tmp_path / "outside.py"
    external.write_text("outside")
    try:
        (root / "backend/app/external.py").symlink_to(external)
    except OSError as error:
        if getattr(error, "winerror", None) == 1314:
            pytest.skip("Windows does not grant symlink creation to this test process")
        raise
    with pytest.raises(ValueError, match="symlinks"):
        _module.create_package(root, tmp_path / "app.zip")


@pytest.mark.skipif(os.name == "nt", reason="Linux App Service startup requires a POSIX shell and paths")
def test_company_startup_forces_company_profile_and_verifies_schema_before_server(tmp_path):
    root = Path(__file__).resolve().parents[2]
    tools = tmp_path / "bin"
    tools.mkdir()
    fake = tools / "python"
    fake.write_text('#!/bin/bash\nprintf "%s %s\\n" "$DEPLOYMENT_PROFILE" "$*" >> "$STARTUP_TEST_LOG"\n')
    fake.chmod(0o700)
    log = tmp_path / "startup.log"
    result = subprocess.run(["bash", str(root / "startup-company-azure.sh")],
        env={**os.environ, "PATH": f"{tools}:{os.environ['PATH']}", "DEPLOYMENT_PROFILE": "development",
             "STARTUP_TEST_LOG": str(log)}, capture_output=True, text=True)
    assert result.returncode == 0
    commands = log.read_text().splitlines()
    assert len(commands) == 2
    # The pipeline migrates as the schema owner; company startup only checks the schema is current.
    assert commands[0] == "company_azure -m app.schema_check"
    assert commands[1].startswith("company_azure -m uvicorn")
    assert not any("alembic" in command for command in commands)


@pytest.mark.skipif(os.name == "nt", reason="Linux App Service startup requires a POSIX shell and paths")
def test_default_startup_still_upgrades_the_schema_before_server(tmp_path):
    root = Path(__file__).resolve().parents[2]
    tools = tmp_path / "bin"
    tools.mkdir()
    fake = tools / "python"
    fake.write_text('#!/bin/bash\nprintf "%s\\n" "$*" >> "$STARTUP_TEST_LOG"\n')
    fake.chmod(0o700)
    log = tmp_path / "startup.log"
    env = {key: value for key, value in os.environ.items() if key != "STARTUP_SCHEMA"}
    result = subprocess.run(["bash", str(root / "startup.sh")],
        env={**env, "PATH": f"{tools}:{os.environ['PATH']}", "STARTUP_TEST_LOG": str(log)},
        capture_output=True, text=True)
    assert result.returncode == 0
    commands = log.read_text().splitlines()
    assert commands[0].startswith("-m alembic -c backend/alembic.ini upgrade head")
    assert commands[1].startswith("-m uvicorn")


def vendor_dir(tmp_path):
    vendor = tmp_path / "site-packages"
    for name in ["fastapi/__init__.py", "fastapi-0.0.0.dist-info/METADATA", "certifi/cacert.pem",
                 "pkg/tool.sh", "fastapi/__pycache__/__init__.cpython-312.pyc"]:
        path = vendor / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"vendored\r\n")
    return vendor


def test_company_payload_ships_prebuilt_dependencies_under_python_packages(tmp_path):
    root = project(tmp_path)
    output = tmp_path / "app.zip"
    names = _module.create_package(root, output, vendor_dir(tmp_path))
    with zipfile.ZipFile(output) as archive:
        assert sorted(archive.namelist()) == names
        assert "python_packages/fastapi/__init__.py" in names
        assert "python_packages/fastapi-0.0.0.dist-info/METADATA" in names
        # Third-party files are shipped byte-for-byte, including data files such as CA bundles.
        assert archive.read("python_packages/certifi/cacert.pem") == b"vendored\r\n"
        assert archive.read("python_packages/pkg/tool.sh") == b"vendored\r\n"
        assert not any("__pycache__" in name or name.endswith(".pyc") for name in names)
        # Repository-side exclusions still apply to application files.
        assert "backend/app/key.pem" not in names
        assert not any("must not ship" in archive.read(name).decode(errors="ignore") for name in names)


def test_company_payload_without_vendor_has_no_python_packages(tmp_path):
    names = _module.create_package(project(tmp_path), tmp_path / "app.zip")
    assert not any(name.startswith("python_packages/") for name in names)


def test_company_payload_rejects_an_empty_or_missing_vendor_directory(tmp_path):
    root = project(tmp_path)
    with pytest.raises(ValueError, match="not found"):
        _module.create_package(root, tmp_path / "app.zip", tmp_path / "missing")
    empty = tmp_path / "empty"
    empty.mkdir()
    with pytest.raises(ValueError, match="no installed distributions"):
        _module.create_package(root, tmp_path / "app.zip", empty)


def test_company_payload_rejects_vendored_symlinks(tmp_path):
    root = project(tmp_path)
    vendor = vendor_dir(tmp_path)
    external = tmp_path / "outside.py"
    external.write_text("outside")
    try:
        (vendor / "fastapi/linked.py").symlink_to(external)
    except OSError as error:
        if getattr(error, "winerror", None) == 1314:
            pytest.skip("Windows does not grant symlink creation to this test process")
        raise
    with pytest.raises(ValueError, match="symlinks"):
        _module.create_package(root, tmp_path / "app.zip", vendor)


@pytest.mark.skipif(os.name == "nt", reason="Linux App Service startup requires a POSIX shell and paths")
def test_startup_puts_shipped_python_packages_first_on_the_path(tmp_path):
    repo = Path(__file__).resolve().parents[2]
    site = tmp_path / "wwwroot"
    site.mkdir()
    for name in ["startup.sh", "startup-company-azure.sh"]:
        (site / name).write_bytes((repo / name).read_bytes().replace(b"\r\n", b"\n"))
    (site / "python_packages").mkdir()
    tools = tmp_path / "bin"
    tools.mkdir()
    fake = tools / "python"
    fake.write_text('#!/bin/bash\nprintf "%s\n" "$PYTHONPATH" >> "$STARTUP_TEST_LOG"\n')
    fake.chmod(0o700)
    log = tmp_path / "startup.log"
    result = subprocess.run(["bash", str(site / "startup-company-azure.sh")],
        env={**os.environ, "PATH": f"{tools}:{os.environ['PATH']}", "PYTHONPATH": "",
             "STARTUP_TEST_LOG": str(log)}, capture_output=True, text=True)
    assert result.returncode == 0
    for line in log.read_text().splitlines():
        assert line.split(":")[:2] == [str(site / "python_packages"), str(site / "backend")]
