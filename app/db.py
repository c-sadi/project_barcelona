from urllib.parse import urlparse

from supabase import Client, create_client

from app.config import Settings, get_settings


class SupabaseConfigurationError(RuntimeError):
    pass


def create_supabase_client(settings: Settings | None = None) -> Client:
    config = settings or get_settings()
    if not config.supabase_url or not config.supabase_service_key:
        raise SupabaseConfigurationError(
            "Set SUPABASE_URL and SUPABASE_SERVICE_KEY in the backend environment."
        )

    parsed_url = urlparse(config.supabase_url)
    if parsed_url.scheme not in {"http", "https"} or not parsed_url.netloc:
        raise SupabaseConfigurationError("SUPABASE_URL must be an absolute HTTP(S) URL.")

    return create_client(
        config.supabase_url,
        config.supabase_service_key.get_secret_value(),
    )
