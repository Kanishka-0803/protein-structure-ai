import os
from celery import Celery
from ..core.config import settings
from ..core.database import SessionLocal
from ..models.models import Prediction
from ..services.ai_predictor import (
    predict_3d_structure_esmfold,
    estimate_protein_properties,
    annotate_pdb_with_properties,
)
from ..services.function_knn import compute_reference_identities

celery_app = Celery("protein_tasks", broker=settings.REDIS_URL, backend=settings.REDIS_URL)


def execute_prediction_pipeline(prediction_id: int):
    db = SessionLocal()
    try:
        pred = db.query(Prediction).filter(Prediction.id == prediction_id).first()
        if not pred:
            return

        pred.status = "processing"
        db.commit()

        # 1. Obtain 3D coordinates (uploaded PDB or ESMFold prediction)
        if pred.input_type == "pdb" and pred.pdb_file_path and os.path.exists(pred.pdb_file_path):
            with open(pred.pdb_file_path, "r") as f:
                raw_pdb = f.read()
            structure_source = "uploaded_pdb"
        else:
            raw_pdb, structure_source = predict_3d_structure_esmfold(pred.sequence)

        # 2. Estimate biophysical, structural & functional properties
        props = estimate_protein_properties(
            pred.sequence,
            raw_pdb,
            structure_source=structure_source,
        )

        # 3. Global BLOSUM62 alignment identity against the 6 built-in Swiss-Prot references
        msa_text = f">{pred.protein_name}_query\n{pred.sequence}"
        props["homologs"] = compute_reference_identities(pred.sequence)

        # 4. Write annotated PDB file to storage
        project_dir = os.path.join(settings.STORAGE_DIR, f"project_{pred.project_id}")
        os.makedirs(project_dir, exist_ok=True)
        annotated_pdb_path = os.path.join(project_dir, f"pred_{pred.id}_annotated.pdb")
        with open(annotated_pdb_path, "w") as f:
            f.write(annotate_pdb_with_properties(raw_pdb, props["residues"]))

        pred.msa_data = msa_text
        pred.results_json = props
        pred.pdb_file_path = f"/storage/project_{pred.project_id}/pred_{pred.id}_annotated.pdb"
        pred.status = "completed"
        db.commit()
    except Exception as e:
        db.rollback()
        pred = db.query(Prediction).filter(Prediction.id == prediction_id).first()
        if pred:
            pred.status = "failed"
            pred.results_json = {"error": str(e)}
            db.commit()
    finally:
        db.close()


@celery_app.task(name="run_protein_prediction_task")
def run_protein_prediction_task(prediction_id: int):
    execute_prediction_pipeline(prediction_id)