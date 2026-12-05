import asyncio
from starlette.requests import Request
from starlette.responses import JSONResponse

from app.core.config import Settings
from app.core.security_headers import add_security_headers


def _make_request(path: str, headers: list[tuple[bytes, bytes]] | None = None) -> Request:
    scope = {
        "type": "http",
        "method": "GET",
        "path": path,
        "scheme": "http",
        "headers": headers or [],
    }
    return Request(scope)


def test_settings_cors_origins_parsing():
    s_default = Settings()
    assert s_default.get_cors_origins() == ["*"]

    s_prod = Settings(CORS_ORIGINS="https://doctor.precare.vn, https://app.precare.vn")
    assert s_prod.get_cors_origins() == [
        "https://doctor.precare.vn",
        "https://app.precare.vn",
    ]


def test_security_headers_middleware_adds_hardening_and_hsts_on_https():
    async def _call_next(_req: Request):
        return JSONResponse({"ok": True})

    res_http = asyncio.run(add_security_headers(_make_request("/api/v1/ping"), _call_next))
    assert res_http.status_code == 200
    assert res_http.headers["X-Content-Type-Options"] == "nosniff"
    assert res_http.headers["X-Frame-Options"] == "DENY"
    assert res_http.headers["Referrer-Policy"] == "strict-origin-when-cross-origin"
    assert res_http.headers["Cache-Control"] == "no-store"
    assert "Strict-Transport-Security" not in res_http.headers

    res_https = asyncio.run(
        add_security_headers(
            _make_request("/api/v1/ping", headers=[(b"x-forwarded-proto", b"https")]),
            _call_next,
        )
    )
    assert res_https.status_code == 200
    assert (
        res_https.headers["Strict-Transport-Security"]
        == "max-age=31536000; includeSubDomains"
    )
