import pytest
from pydantic import SecretStr

from app.config import Settings
from app.db import SupabaseConfigurationError, create_supabase_client


def test_supabase_client_requires_server_credentials() -> None:
    with pytest.raises(SupabaseConfigurationError, match="SUPABASE_URL"):
        create_supabase_client(Settings())


def test_supabase_client_rejects_invalid_url() -> None:
    settings = Settings(
        supabase_url="not-a-url",
        supabase_service_key=SecretStr("test-secret"),
    )

    with pytest.raises(SupabaseConfigurationError, match="absolute HTTP"):
        create_supabase_client(settings)
