import os
import sys
from pathlib import Path

# Allow running from D:\protein-structure-ai\backend
BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import settings
from app.core.database import SessionLocal
from app.models.models import Prediction
from app.services.ai_predictor import (
    annotate_pdb_with_properties,
    estimate_protein_properties,
    predict_3d_structure_esmfold,
)

try:
    from app.services.homology_msa import generate_msa_and_homologs
except ModuleNotFoundError:
    def generate_msa_and_homologs(protein_name: str, sequence: str):
        return f">{protein_name}_query\n{sequence}", []


def reprocess_all():
    db = SessionLocal()
    try:
        preds = db.query(Prediction).order_by(Prediction.id.asc()).all()
        print(f"Found {len(preds)} predictions in database.")
        for pred in preds:
            print(f"Reprocessing #{pred.id} ({pred.protein_name}, {pred.input_type})...", end=" ")
            project_dir = os.path.join(settings.STORAGE_DIR, f"project_{pred.project_id}")
            os.makedirs(project_dir, exist_ok=True)
            raw_pdb_path = os.path.join(project_dir, f"pred_{pred.id}_raw.pdb")
            ann_pdb_path = os.path.join(project_dir, f"pred_{pred.id}_annotated.pdb")

            # Reuse existing PDB on disk if available so uploaded structures or prior folds stay intact
            if pred.input_type == "pdb" and os.path.exists(raw_pdb_path):
                with open(raw_pdb_path, "r") as f:
                    raw_pdb = f.read()
                structure_source = "uploaded_pdb"
            elif os.path.exists(ann_pdb_path):
                with open(ann_pdb_path, "r") as f:
                    raw_pdb = f.read()
                is_fallback = "APPROXIMATE BACKBONE" in raw_pdb
                structure_source = (
                    "uploaded_pdb"
                    if pred.input_type == "pdb"
                    else ("fallback" if is_fallback else "esmfold")
                )
            else:
                raw_pdb, structure_source = predict_3d_structure_esmfold(pred.sequence)

            props = estimate_protein_properties(
                pred.sequence,
                raw_pdb,
                structure_source=structure_source,
            )
            msa_text, homologs = generate_msa_and_homologs(pred.protein_name, pred.sequence)
            props["homologs"] = homologs

            with open(ann_pdb_path, "w") as f:
                f.write(annotate_pdb_with_properties(raw_pdb, props["residues"]))

            pred.msa_data = msa_text
            pred.results_json = props
            pred.pdb_file_path = f"/storage/project_{pred.project_id}/pred_{pred.id}_annotated.pdb"
            pred.status = "completed"
            db.commit()

            bio = props["biophysical_metrics"]
            func = props["function_classification"]
            print(
                f"DONE | Sol={bio['solubility_score']} ({bio['solubility_method']}) | "
                f"Func={func['predicted_enzyme_class']}"
            )
    finally:
        db.close()


if __name__ == "__main__":
    reprocess_all()