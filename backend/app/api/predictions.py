import json
import os
from pathlib import Path
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, BackgroundTasks
from fastapi.responses import Response
from sqlalchemy.orm import Session
from ..core.config import settings
from ..core.database import get_db
from ..core.security import get_current_user, require_admin
from ..models.models import User, Project, Prediction
from ..schemas.schemas import PredictionOut
from ..services.ai_predictor import clean_sequence
from ..services.bio_parser import parse_fasta_content, parse_pdb_content
from ..services.mutations import detect_mutations, mutation_score
from ..services.report_generator import build_prediction_pdf
from ..worker.tasks import execute_prediction_pipeline, run_protein_prediction_task

router = APIRouter(prefix="/api/predictions", tags=["Predictions & Export"])


def dispatch_prediction(prediction_id: int, background_tasks: BackgroundTasks):
    try:
        run_protein_prediction_task.delay(prediction_id)
    except Exception:
        background_tasks.add_task(execute_prediction_pipeline, prediction_id)


def upsert_prediction(
    db: Session,
    project_id: int,
    protein_name: str,
    sequence: str,
    input_type: str,
) -> Prediction:
    existing = (
        db.query(Prediction)
        .filter(
            Prediction.project_id == project_id,
            Prediction.protein_name == protein_name,
            Prediction.sequence == sequence,
            Prediction.input_type == input_type,
        )
        .first()
    )
    if existing:
        existing.status = "pending"
        existing.results_json = None
        existing.msa_data = None
        pred = existing
    else:
        pred = Prediction(
            project_id=project_id,
            protein_name=protein_name,
            sequence=sequence,
            input_type=input_type,
            status="pending",
        )
        db.add(pred)
    db.commit()
    db.refresh(pred)
    return pred


@router.post("/submit/{project_id}")
async def submit_prediction(
    project_id: int,
    background_tasks: BackgroundTasks,
    sequence_text: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    project = db.query(Project).filter(Project.id == project_id).first()
    if not project or (project.owner_id != current_user.id and current_user.role != "admin"):
        raise HTTPException(status_code=404, detail="Project not found")

    created_predictions = []

    try:
        if file:
            raw_bytes = await file.read()
            content = raw_bytes.decode("utf-8", errors="ignore")
            if file.filename.lower().endswith((".pdb", ".cif", ".mmcif")):
                seq, pdb_text = parse_pdb_content(content)
                seq = clean_sequence(seq)
                pred = upsert_prediction(db, project.id, file.filename, seq, "pdb")

                project_dir = os.path.join(settings.STORAGE_DIR, f"project_{project.id}")
                os.makedirs(project_dir, exist_ok=True)
                raw_pdb_path = os.path.join(project_dir, f"pred_{pred.id}_raw.pdb")
                with open(raw_pdb_path, "w") as f:
                    f.write(pdb_text)
                pred.pdb_file_path = raw_pdb_path
                db.commit()
                dispatch_prediction(pred.id, background_tasks)
                created_predictions.append(pred)
            else:
                records = parse_fasta_content(content)
                for rec in records:
                    cleaned_seq = clean_sequence(rec["sequence"])
                    pred = upsert_prediction(db, project.id, rec["name"], cleaned_seq, "fasta")
                    dispatch_prediction(pred.id, background_tasks)
                    created_predictions.append(pred)
        elif sequence_text:
            records = parse_fasta_content(sequence_text)
            for rec in records:
                cleaned_seq = clean_sequence(rec["sequence"])
                pred = upsert_prediction(db, project.id, rec["name"], cleaned_seq, "fasta")
                dispatch_prediction(pred.id, background_tasks)
                created_predictions.append(pred)
        else:
            raise HTTPException(status_code=400, detail="Provide either a FASTA sequence or a FASTA/PDB file.")
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))

    return {
        "submitted_count": len(created_predictions),
        "predictions": [PredictionOut.model_validate(p) for p in created_predictions],
    }


@router.get("/compare/{pred_a_id}/{pred_b_id}")
def compare_variants(
    pred_a_id: int,
    pred_b_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    pred_a = db.query(Prediction).filter(Prediction.id == pred_a_id).first()
    pred_b = db.query(Prediction).filter(Prediction.id == pred_b_id).first()
    if not pred_a or not pred_b:
        raise HTTPException(status_code=404, detail="One or both predictions not found")

    muts = detect_mutations(pred_a.sequence, pred_b.sequence)
    if muts is None:
        return {
            "compatible": False,
            "reason": "Substitution scoring requires equal-length sequences",
            "mutations": [],
        }

    scored = []
    for pos1, wt, mt in muts[:20]:
        delta_ll = round(mutation_score(pred_a.sequence, pos1, wt, mt), 3)
        scored.append({
            "position": pos1,
            "wild_type": wt,
            "mutant": mt,
            "label": f"{wt}{pos1}{mt}",
            "esm2_delta_logp": delta_ll,
            "interpretation": "Likely destabilizing / conserved" if delta_ll < -1.0 else "Neutral / tolerated",
        })

    return {
        "compatible": True,
        "mutation_count": len(muts),
        "mutations": scored,
    }


@router.get("/{prediction_id}", response_model=PredictionOut)
def get_prediction(prediction_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    pred = db.query(Prediction).filter(Prediction.id == prediction_id).first()
    if not pred:
        raise HTTPException(status_code=404, detail="Prediction not found")
    return pred


@router.delete("/{prediction_id}")
def delete_prediction(prediction_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    pred = db.query(Prediction).filter(Prediction.id == prediction_id).first()
    if not pred:
        raise HTTPException(status_code=404, detail="Prediction not found")
    project = db.query(Project).filter(Project.id == pred.project_id).first()
    if not project or (project.owner_id != current_user.id and current_user.role != "admin"):
        raise HTTPException(status_code=404, detail="Prediction not found")

    project_dir = os.path.join(settings.STORAGE_DIR, f"project_{pred.project_id}")
    for suffix in ("_raw.pdb", "_annotated.pdb"):
        fpath = os.path.join(project_dir, f"pred_{pred.id}{suffix}")
        if os.path.exists(fpath):
            try:
                os.remove(fpath)
            except OSError:
                pass

    db.delete(pred)
    db.commit()
    return {"deleted": True, "prediction_id": prediction_id}


@router.get("/{prediction_id}/export/pdf")
def export_pdf_report(prediction_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    pred = db.query(Prediction).filter(Prediction.id == prediction_id).first()
    if not pred or pred.status != "completed":
        raise HTTPException(status_code=400, detail="Completed prediction required for PDF export")
    pdf_bytes = build_prediction_pdf(pred)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={pred.protein_name}_report.pdf"},
    )


@router.get("/{prediction_id}/export/pdb")
def export_annotated_pdb(prediction_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    pred = db.query(Prediction).filter(Prediction.id == prediction_id).first()
    if not pred or not pred.pdb_file_path:
        raise HTTPException(status_code=404, detail="Annotated PDB not available")
    rel_path = pred.pdb_file_path.replace("/storage/", "")
    full_path = os.path.join(settings.STORAGE_DIR, rel_path)
    with open(full_path, "r") as f:
        pdb_content = f.read()
    return Response(
        content=pdb_content,
        media_type="chemical/x-pdb",
        headers={"Content-Disposition": f"attachment; filename={pred.protein_name}_annotated.pdb"},
    )


@router.get("/admin/analytics")
def admin_analytics(db: Session = Depends(get_db), admin_user: User = Depends(require_admin)):
    total_users = db.query(User).count()
    total_projects = db.query(Project).count()
    total_predictions = db.query(Prediction).count()
    completed = db.query(Prediction).filter(Prediction.status == "completed").count()

    metrics_path = Path(__file__).resolve().parent.parent / "ml_artifacts" / "solubility_metrics.json"
    benchmark_metrics = []
    if metrics_path.exists():
        try:
            with open(metrics_path, "r") as f:
                benchmark_metrics.append(json.load(f))
        except Exception:
            benchmark_metrics = []

    return {
        "total_users": total_users,
        "total_projects": total_projects,
        "total_predictions": total_predictions,
        "completed_predictions": completed,
        "benchmark_metrics": benchmark_metrics,
    }