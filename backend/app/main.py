from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from .core.config import settings
from .core.database import Base, engine
from .api import auth, projects, predictions

Base.metadata.create_all(bind=engine)

app = FastAPI(title=settings.PROJECT_NAME)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/storage", StaticFiles(directory=settings.STORAGE_DIR), name="storage")

app.include_router(auth.router)
app.include_router(projects.router)
app.include_router(predictions.router)

@app.get("/")
def health_check():
    return {"status": "running", "project": settings.PROJECT_NAME}