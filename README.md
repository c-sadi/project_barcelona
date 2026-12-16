# Project Barcelona

FastAPI backend for the video-captioning workflow.

## Run locally

Requires Python 3.11 or newer.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e ".[dev]"
Copy-Item .env.example .env
python -m uvicorn app.main:app --reload
```

The API health check is available at `http://127.0.0.1:8000/health`. It does not
require Supabase credentials. Set `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` in
`.env` before using the server-side database client. Keep the service key out of
the frontend and never commit `.env`.

The background queue and shared subtitle models are foundation components; the
pipeline ticket will connect them to the video-processing endpoints.

## Tests

```powershell
python -m pytest
```

The Supabase read/write integration test is skipped unless `SUPABASE_TEST_URL`
and `SUPABASE_TEST_SERVICE_KEY` point to a separate test project. It inserts,
reads, and removes only a uniquely named test brand.