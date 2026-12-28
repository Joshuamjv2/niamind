"""Settings, read from environment variables (or a local .env file). One place, validated at start-up."""

import base64
from functools import lru_cache
from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

_INSECURE_SECRET_PREFIX = "change-me"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # --- app ---
    app_env: Literal["development", "test", "production"] = "development"
    app_name: str = "Niamind API"
    log_level: str = "INFO"
    enable_docs: bool = (
        True  # /docs and /openapi.json; forced off in production unless set explicitly
    )
    # comma separated list of allowed browser origins
    cors_origins: Annotated[list[str], NoDecode] = ["http://localhost:5173"]

    # --- database and cache ---
    database_url: str = "postgresql+asyncpg://niamind:niamind@localhost:5432/niamind"
    db_pool_size: int = 10
    db_max_overflow: int = 10
    redis_url: str = "redis://localhost:6379/0"

    # --- auth ---
    secret_key: str = Field(
        default=f"{_INSECURE_SECRET_PREFIX}-dev-only-secret-key-not-for-production", min_length=32
    )
    jwt_algorithm: Literal["HS256", "HS384", "HS512"] = "HS256"
    access_token_minutes: int = 15
    refresh_token_days: int = 30
    refresh_cookie_name: str = "niamind_refresh"
    cookie_secure: bool = False  # True behind HTTPS (production)
    cookie_domain: str | None = None
    cookie_samesite: Literal["lax", "strict", "none"] = "lax"
    auth_path: str = "/v1/auth"  # the refresh cookie is only sent here

    # the Niamind team signs in with a second step (an authenticator app) before anything team-only opens
    team_two_step: bool = True
    # Niamind's owner: on the team, with this confirmed address. Only they see members' emails, one person at a time
    owner_email: str = "joshuamjv22@gmail.com"

    # argon2id. Spec target: 64 MiB, 3 passes, tune to ~150 ms on the real server.
    argon2_memory_kib: int = 65536
    argon2_time_cost: int = 3
    argon2_parallelism: int = 1
    password_min_length: int = 10

    # codes sent by email (verify email, password reset)
    code_ttl_minutes: int = 10
    code_max_attempts: int = 5

    # --- rate limits (fixed windows, Redis) ---
    login_max_failures: int = 5
    login_window_seconds: int = 900
    login_account_max_failures: int = 20  # per email from anywhere, so many addresses cannot guess
    worker_interval_seconds: int = 300
    # One address can be a whole room of people: a meetup's Wi-Fi, or a phone network's shared address.
    # These only stop floods; guessing at one account is limited per account, above.
    ip_login_max_attempts: int = 200
    signup_per_ip_per_hour: int = 100
    signups_worth_a_look: int = 150  # in an hour, from everywhere: the team is emailed
    forgot_per_ip_per_hour: int = 60
    uploads_per_ip_per_hour: int = 600  # each person has their own daily limit too
    code_requests_per_hour: int = 5  # per account
    rate_limit_fail_open: bool = True  # if Redis is down, allow the request but log loudly

    # --- sign in with Google / Apple (a provider is on only when its keys are set) ---
    # Where this API is reachable from the browser; the provider redirects back to it
    public_api_url: str = "http://localhost:8000"
    # Where the web app lives; people are sent back here after signing in
    frontend_url: str = "http://localhost:5173"
    # The public website (niamind.com). Each space's public page lives under it, at /spaces/<name>
    site_url: str = "http://localhost:5174"
    google_client_id: str | None = None
    google_client_secret: str | None = None
    apple_client_id: str | None = None  # the "Services ID", e.g. com.niamind.web
    apple_team_id: str | None = None
    apple_key_id: str | None = None
    apple_private_key: str | None = None  # contents of the .p8 file; "\n" is accepted for newlines
    oauth_state_ttl_seconds: int = 600
    oauth_pending_ttl_seconds: int = (
        900  # time to finish "choose a handle" after returning from Google
    )

    # --- photos (video later: the media table already has a `kind`) ---
    # local = files on this machine (development), s3 = Cloudflare R2 / Backblaze B2 / any S3 API,
    # disabled = upload endpoints answer 503
    media_storage: Literal["local", "s3", "disabled"] = "local"
    media_local_dir: str = ".media"
    # Public address of processed photos, e.g. https://img.example.com (no trailing slash).
    # Local storage serves them from this API under /media.
    media_public_base_url: str | None = None
    s3_endpoint_url: str | None = None  # R2: https://<account id>.r2.cloudflarestorage.com
    s3_region: str = "auto"
    s3_access_key_id: str | None = None
    s3_secret_access_key: str | None = None
    # Two buckets is the safe setup: uploads land in the private one, only processed copies are public.
    s3_bucket_incoming: str | None = None
    s3_bucket_public: str | None = None
    media_max_bytes: int = 10 * 1024 * 1024
    media_max_pixels: int = 40_000_000  # decompression-bomb guard (a 48 MP phone photo passes)
    media_processing_concurrency: int = 1  # photos decoded at once; each can need ~150 MB of memory
    media_daily_uploads: int = 20  # per person, rolling 24 hours
    media_max_pending: int = 6  # uploads started but not finished
    media_max_per_post: int = 4

    # ---- spaces and posts
    space_people: int = (
        3  # in a new space before posts and rooms open; the team changes it in the app
    )
    space_cap: int = 12  # soft cap on open spaces per person
    spaces_waiting_per_person: int = 3  # not approved yet, at once
    spaces_created_per_day: int = 3
    posts_per_day: int = 30
    comments_per_day: int = 200
    rooms_opened_per_day: int = 6
    room_messages_per_minute: int = 20
    live_connections_per_person: int = 12  # open apps and tabs at once, per API process
    room_wrong_codes_per_hour: int = 10  # tries at a private room's code, per person
    room_close_grace_seconds: int = 60  # the heads-up before a closed room is deleted
    room_empty_minutes: int = 10  # an empty room is deleted after this
    room_away_minutes: int = 5  # someone whose app has not checked in for this long has left
    room_quiet_minutes: int = 60  # a room nobody has said anything in for this long closes

    # Daily database backup to this private R2 bucket (uses the S3_* keys). Unset: no backups.
    # Never the photo bucket: that one is public.
    backup_bucket: str | None = None
    backup_keep_days: int = 30
    porch_chat_hours: int = 6  # the porch never closes, so its chat is cleared as it ages
    stamps_per_week: int = 10  # a fresh set every Monday, in each person's own time zone
    letter_post_times: str = "08:00,17:00"  # when the post goes out, in the reader's time zone
    letters_deliver_now: bool = False  # for trying things locally: skip the wait for the post
    letter_delay_minutes: int = (
        0  # for trying things locally: arrive this many minutes after sealing (0: the post)
    )
    friend_requests_per_day: int = 20
    room_voice_max_bytes: int = (
        1_500_000  # a minute of speech is far smaller; this leaves room for any browser
    )
    media_upload_url_seconds: int = 600
    media_pending_ttl_minutes: int = 60  # an upload never completed is removed after this
    media_unattached_ttl_hours: int = 24  # a ready photo never used in a post is removed after this
    media_webp_quality: int = 80
    # 0 switches the AVIF copies off
    media_avif_quality: int = 60
    album_max_photos: int = 500
    space_photos_max: int = 6
    # the four numbers above are defaults: the team can change them in the app (Team page)

    # --- network ---
    # Direct neighbours we believe about X-Forwarded-For (your reverse proxy). Default: loopback and
    # private ranges, i.e. Docker networks. Never put public ranges here.
    trusted_proxy_cidrs: Annotated[list[str], NoDecode] = [
        "127.0.0.0/8",
        "::1/128",
        "10.0.0.0/8",
        "172.16.0.0/12",
        "192.168.0.0/16",
        "fc00::/7",
    ]
    # Turn on when the domain is proxied by Cloudflare: the real visitor address is then read from
    # CF-Connecting-IP, but only when the connection really came from a Cloudflare address.
    behind_cloudflare: bool = False
    # Requests per minute per address for the whole API (a safety net, not a product feature)
    api_requests_per_minute: int = 3000
    # the same per signed-in person. Opening the app is about a dozen; a busy room, one or two a second
    person_requests_per_minute: int = 600
    # Keep concurrent password hashes bounded: each one needs argon2_memory_kib of RAM
    argon2_concurrency: int = 2

    # --- extra sign-up protection (each is off until you set it) ---
    turnstile_secret_key: str | None = None  # Cloudflare Turnstile; the web app sends the token
    check_breached_passwords: bool = False  # Have I Been Pwned range API (k-anonymity)
    block_disposable_emails: bool = True

    # --- email ---
    email_backend: Literal["console", "smtp"] = "console"
    email_from: str = "Niamind <info@niamind.com>"
    smtp_host: str = "localhost"
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: str | None = None
    smtp_starttls: bool = True

    # --- phone notifications ---
    # Make one with `python -m app.cli push-key`. Unset: no notifications, and the app doesn't offer them.
    # Changing it later turns them off for everyone until they turn them on again.
    vapid_private_key: str | None = None
    push_interval_seconds: int = 15  # how often the worker looks for something to send

    # --- product constants ---
    terms_version: str = "terms-2026-12"
    default_timezone: str = "Africa/Kampala"

    @field_validator("cors_origins", "trusted_proxy_cidrs", mode="before")
    @classmethod
    def _split_origins(cls, v: object) -> object:
        if isinstance(v, str) and not v.strip().startswith("["):
            return [o.strip() for o in v.split(",") if o.strip()]
        return v

    @model_validator(mode="after")
    def _production_guards(self) -> "Settings":
        if self.app_env == "production":
            key = self.secret_key.lower()
            # the built-in development key, or a placeholder copied from a template unchanged
            if self.secret_key.startswith(_INSECURE_SECRET_PREFIX) or any(
                w in key
                for w in ("change-me", "changeme", "your_secret", "secret_key_here", "example")
            ):
                raise ValueError("SECRET_KEY must be set to a long random value in production")
            if not self.cookie_secure:
                raise ValueError("COOKIE_SECURE must be true in production")
            if self.media_storage == "local":
                raise ValueError("MEDIA_STORAGE must be s3 (or disabled) in production")
            if any(o.startswith("http://") for o in self.cors_origins):
                raise ValueError("CORS_ORIGINS must all be https:// in production")
            if self.site_url.startswith("http://localhost"):
                self.site_url = "https://niamind.com"  # the website, unless SITE_URL says otherwise
        if self.vapid_private_key:
            try:
                raw = self.vapid_private_key
                ok = len(base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4))) == 32
            except ValueError:
                ok = False
            if not ok:
                raise ValueError(
                    "VAPID_PRIVATE_KEY isn't right: make one with `python -m app.cli push-key`"
                )
        if self.media_storage == "s3":
            missing = [
                name
                for name, value in {
                    "S3_ENDPOINT_URL": self.s3_endpoint_url,
                    "S3_ACCESS_KEY_ID": self.s3_access_key_id,
                    "S3_SECRET_ACCESS_KEY": self.s3_secret_access_key,
                    "S3_BUCKET_PUBLIC": self.s3_bucket_public,
                    "MEDIA_PUBLIC_BASE_URL": self.media_public_base_url,
                }.items()
                if not value
            ]
            if missing:
                raise ValueError(f"MEDIA_STORAGE=s3 needs: {', '.join(missing)}")
        return self

    @property
    def docs_enabled(self) -> bool:
        return self.enable_docs and self.app_env != "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
