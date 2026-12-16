import os
from uuid import uuid4

import pytest
from pydantic import SecretStr

from app.config import Settings
from app.db import create_supabase_client

pytestmark = pytest.mark.integration


def test_supabase_can_write_and_read_a_brand() -> None:
    url = os.getenv("SUPABASE_TEST_URL")
    service_key = os.getenv("SUPABASE_TEST_SERVICE_KEY")
    if not url or not service_key:
        pytest.skip("Set test-project Supabase credentials to run this integration test.")

    production_url = Settings().supabase_url
    if production_url and url.rstrip("/") == production_url.rstrip("/"):
        pytest.fail("The Supabase integration test must use a separate test project.")

    client = create_supabase_client(
        Settings(
            supabase_url=url,
            supabase_service_key=SecretStr(service_key),
        )
    )
    name = f"__fastapi_smoke_{uuid4().hex}"
    brand_id: str | None = None
    try:
        inserted = client.table("brands").insert({"name": name}).execute()
        assert inserted.data
        brand_id = inserted.data[0]["id"]

        selected = client.table("brands").select("id,name").eq("id", brand_id).single().execute()
        assert selected.data == {"id": brand_id, "name": name}
    finally:
        if brand_id:
            client.table("brands").delete().eq("id", brand_id).execute()
