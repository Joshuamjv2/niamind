# Security headers for the web app

Set these where the app is served (Traefik, nginx, Cloudflare Pages, ...). They limit what a page may load or
send, so a script that sneaks in through a bad dependency or a user-supplied string cannot phone home or
take over the page. Replace `api.example.com` and `img.example.com` with your own addresses.

```
Content-Security-Policy:
  default-src 'self';
  script-src 'self' https://challenges.cloudflare.com;
  frame-src https://challenges.cloudflare.com;
  style-src 'self';
  style-src-attr 'unsafe-inline';
  img-src 'self' data: blob: https://img.example.com;
  font-src 'self';
  connect-src 'self' https://api.example.com;
  object-src 'none';
  base-uri 'self';
  form-action 'self';
  frame-ancestors 'none';
  upgrade-insecure-requests
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
Cross-Origin-Opener-Policy: same-origin
```

Photo uploads go straight to the storage address returned by the API (your R2 bucket's S3 address,
e.g. `https://<account>.r2.cloudflarestorage.com`), so add that address to `connect-src` too.
For local development none of this is needed.

Notes
- `style-src-attr 'unsafe-inline'` is needed because React sets some `style="..."` attributes (paper tints, aspect
  ratios). Style *elements* and scripts stay locked down.
- Trusted Types (`require-trusted-types-for 'script'`) is the next step once the Turnstile script is loaded through a
  small policy. The app never writes HTML from text (no `dangerouslySetInnerHTML`), which is the main thing it protects against.
- The refresh token is an httpOnly cookie and the access token lives only in memory, so a stolen page script could
  act as the person while the tab is open but cannot carry the session away.

## Traefik (file provider)

```yaml
http:
  middlewares:
    web-headers:
      headers:
        stsSeconds: 31536000
        stsIncludeSubdomains: true
        contentTypeNosniff: true
        referrerPolicy: strict-origin-when-cross-origin
        permissionsPolicy: "camera=(), microphone=(), geolocation=(), payment=()"
        customResponseHeaders:
          Content-Security-Policy: "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data: blob: https://img.example.com; font-src 'self'; connect-src 'self' https://api.example.com https://<account>.r2.cloudflarestorage.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests"
          Cross-Origin-Opener-Policy: same-origin
```
