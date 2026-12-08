"""Security response headers (CSP etc.) for the single-origin API + SPA deployment."""

# Why each directive (the SPA is one origin: API and built Vite assets together):
# - script-src 'self': Vite emits only external module scripts; no inline scripts or eval are used.
# - style-src 'unsafe-inline': React inline `style=` attributes and Puck/Chart.js need it. Fonts CSS
#   (Figtree) is loaded from Google Fonts, hence fonts.googleapis.com / fonts.gstatic.com.
# - img-src data: blob:: uploaded About-page images are data: URIs; charts/PDF export use blob:.
# - connect-src: API calls are same-origin; MSAL talks to Microsoft sign-in only.
# - frame-src: MSAL silent token renewal iframe (and its redirect back to this origin).
# - frame-ancestors/object-src/base-uri/form-action: block clickjacking, plugins and base/form hijacking.
CONTENT_SECURITY_POLICY = "; ".join([
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self' https://login.microsoftonline.com",
    "frame-src 'self' https://login.microsoftonline.com",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://login.microsoftonline.com",
])

HSTS = "max-age=31536000; includeSubDomains"


class SecurityHeadersMiddleware:
    """Pure ASGI so the headers are also present on error responses raised by routes."""

    def __init__(self, app, hsts: bool = False):
        self.app = app
        self.headers = [
            (b"content-security-policy", CONTENT_SECURITY_POLICY.encode()),
            (b"x-content-type-options", b"nosniff"),
            (b"referrer-policy", b"no-referrer"),
            (b"x-frame-options", b"DENY"),
        ]
        # HSTS only where we know TLS is terminated (App Service); never on local http.
        if hsts:
            self.headers.append((b"strict-transport-security", HSTS.encode()))

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                message["headers"] = [*message.get("headers", []), *self.headers]
            await send(message)

        await self.app(scope, receive, send_with_headers)
