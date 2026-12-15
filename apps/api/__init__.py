"""Load configuration before modules bind paths and timeouts at import time."""

from dotenv import load_dotenv

load_dotenv("apps/api/.env")
