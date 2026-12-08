from fastapi.testclient import TestClient
import pytest

from app import main


@pytest.fixture
def built_client(tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text("<!doctype html><div id='root'></div>", encoding="utf-8")
    monkeypatch.setattr(main, "FRONTEND_DIST", tmp_path)
    return TestClient(main.create_app())


@pytest.mark.parametrize("path", ["/", "/login/callback", "/logout"])
def test_spa_pages_serve_index_html(built_client, path):
    response = built_client.get(path)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/html")
    assert "id='root'" in response.text


def test_callback_routes_are_exact_not_a_catch_all(built_client):
    assert built_client.get("/login/callback/extra").status_code == 404
    assert built_client.get("/logout/now").status_code == 404
    assert built_client.get("/api/does-not-exist").status_code == 404
    assert built_client.get("/api/does-not-exist").headers["content-type"].startswith("application/json")
    assert built_client.get("/healthz").json() == {"status": "ok"}


@pytest.mark.parametrize("path", ["/", "/login/callback", "/logout"])
def test_spa_entry_pages_are_revalidated_so_a_deployment_is_never_masked_by_an_old_copy(built_client, path):
    # Regression: with no Cache-Control, browsers heuristically reused an old index.html per URL
    # (e.g. /login/callback after sign-out/in), loading a previous release's bundle and menus.
    assert built_client.get(path).headers["cache-control"] == "no-cache"


def test_hashed_assets_are_cached_long_term_but_other_static_files_are_not(tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text("<!doctype html>", encoding="utf-8")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "index-AbC123_x.js").write_text("console.log(1)", encoding="utf-8")
    (tmp_path / "assets" / "logo.svg").write_text("<svg/>", encoding="utf-8")
    monkeypatch.setattr(main, "FRONTEND_DIST", tmp_path)
    client = TestClient(main.create_app())
    assert client.get("/assets/index-AbC123_x.js").headers["cache-control"] == "public, max-age=31536000, immutable"
    assert client.get("/assets/logo.svg").headers["cache-control"] == "no-cache"


@pytest.mark.parametrize("path", ["/login/callback", "/logout"])
def test_callback_pages_report_unbuilt_frontend_like_root(tmp_path, monkeypatch, path):
    monkeypatch.setattr(main, "FRONTEND_DIST", tmp_path)
    assert TestClient(main.create_app()).get(path).status_code == 503
