from datetime import datetime
from typing import Optional, List, Any
from pydantic import BaseModel, EmailStr

class UserCreate(BaseModel):
    email: EmailStr
    password: str
    full_name: str
    role: str = "researcher"

class UserOut(BaseModel):
    id: int
    email: str
    full_name: str
    role: str
    created_at: datetime
    class Config:
        from_attributes = True

class Token(BaseModel):
    access_token: str
    token_type: str
    user: UserOut

class ProjectCreate(BaseModel):
    name: str
    description: Optional[str] = ""

class PredictionOut(BaseModel):
    id: int
    project_id: int
    protein_name: str
    sequence: str
    input_type: str
    status: str
    pdb_file_path: Optional[str] = None
    msa_data: Optional[str] = None
    results_json: Optional[Any] = None
    created_at: datetime
    class Config:
        from_attributes = True

class ProjectOut(BaseModel):
    id: int
    name: str
    description: str
    owner_id: int
    created_at: datetime
    predictions: List[PredictionOut] = []
    class Config:
        from_attributes = True