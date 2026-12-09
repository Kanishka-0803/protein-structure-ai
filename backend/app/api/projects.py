import os
import shutil
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from ..core.config import settings
from ..core.database import get_db
from ..core.security import get_current_user
from ..models.models import User, Project
from ..schemas.schemas import ProjectCreate, ProjectOut

router = APIRouter(prefix="/api/projects", tags=["Projects"])


@router.post("/", response_model=ProjectOut)
def create_project(project_in: ProjectCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    project = Project(name=project_in.name, description=project_in.description, owner_id=current_user.id)
    db.add(project)
    db.commit()
    db.refresh(project)
    return project


@router.get("/", response_model=List[ProjectOut])
def list_projects(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    if current_user.role == "admin":
        return db.query(Project).order_by(Project.created_at.desc()).all()
    return db.query(Project).filter(Project.owner_id == current_user.id).order_by(Project.created_at.desc()).all()


@router.get("/{project_id}", response_model=ProjectOut)
def get_project(project_id: int, search: Optional[str] = None, status: Optional[str] = None, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    project = db.query(Project).filter(Project.id == project_id).first()
    if not project or (project.owner_id != current_user.id and current_user.role != "admin"):
        raise HTTPException(status_code=404, detail="Project not found")

    preds = project.predictions
    if search:
        preds = [p for p in preds if search.lower() in p.protein_name.lower() or search.lower() in p.sequence.lower()]
    if status:
        preds = [p for p in preds if p.status == status]
    project.predictions = preds
    return project


@router.delete("/{project_id}")
def delete_project(project_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    project = db.query(Project).filter(Project.id == project_id).first()
    if not project or (project.owner_id != current_user.id and current_user.role != "admin"):
        raise HTTPException(status_code=404, detail="Project not found")

    project_dir = os.path.join(settings.STORAGE_DIR, f"project_{project.id}")
    if os.path.isdir(project_dir):
        shutil.rmtree(project_dir, ignore_errors=True)

    db.delete(project)
    db.commit()
    return {"deleted": True, "project_id": project_id}