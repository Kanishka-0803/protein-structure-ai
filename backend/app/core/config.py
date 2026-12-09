import os
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    PROJECT_NAME: str = "AI-Based Protein Structure Property Estimation"
    SECRET_KEY: str = "super-secret-protein-ai-key-2026"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24
    # Uses PostgreSQL if available, falls back to SQLite seamlessly
    DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite:///./protein_ai.db")
    REDIS_URL: str = os.getenv("REDIS_URL", "redis://localhost:6379/0")
    STORAGE_DIR: str = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../storage"))

settings = Settings()
os.makedirs(settings.STORAGE_DIR, exist_ok=True)