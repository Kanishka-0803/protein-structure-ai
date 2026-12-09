import random
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.core.database import Base, get_db
from app.core.security import get_password_hash, create_access_token
from app.models.models import User, Project, Prediction
from app.services.ai_predictor import clean_sequence, estimate_protein_properties, get_esm2_mean_embedding
from app.services.function_knn import predict_function_knn

MINI_PDB = "\n".join([
    "ATOM      1  CA  ALA A   1       0.000   0.000   0.000  1.00 90.00           C",
    "ATOM      2  CA  CYS A   2       3.800   0.000   0.000  1.00 90.00           C",
    "ATOM      3  CA  ASP A   3       5.500   3.400   0.000  1.00 90.00           C",
    "ATOM      4  CA  GLU A   4       3.800   6.800   0.000  1.00 90.00           C",
    "ATOM      5  CA  PHE A   5       0.000   6.800   0.000  1.00 90.00           C",
    "ATOM      6  CA  GLY A   6      -1.700   3.400   0.000  1.00 90.00           C",
    "END",
])


@pytest.fixture()
def client_and_db(tmp_path: Path):
    db_file = tmp_path / "test_protein.db"
    engine = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as client:
        db = TestingSessionLocal()
        yield client, db
        db.close()
    app.dependency_overrides.clear()


# 1. Sequence validation: rejects invalid residues and length <5 or >400
def test_clean_sequence_validation():
    assert clean_sequence("  acdefghiklmnpqrstvwy  ") == "ACDEFGHIKLMNPQRSTVWY"

    with pytest.raises(ValueError, match="Unsupported residues"):
        clean_sequence("ACDEFXGHIK")

    with pytest.raises(ValueError, match="Length must be 5-400"):
        clean_sequence("ACDE")

    with pytest.raises(ValueError, match="Length must be 5-400"):
        clean_sequence("A" * 401)


# 2. Two-sequence FASTA batch creates two Prediction rows
def test_two_sequence_fasta_batch(client_and_db, monkeypatch):
    client, db = client_and_db
    monkeypatch.setattr("app.api.predictions.dispatch_prediction", lambda pred_id, bg: None)

    user = User(email="a@example.com", hashed_password=get_password_hash("pass123"), full_name="User A", role="researcher")
    db.add(user)
    db.commit()
    db.refresh(user)

    proj = Project(name="Batch Test", description="", owner_id=user.id)
    db.add(proj)
    db.commit()
    db.refresh(proj)

    token = create_access_token({"sub": user.email})
    fasta_payload = ">SeqOne\nFVNQHLCGSHLVEALYLVCGERGFFYTPKT\n>SeqTwo\nMQIFVKTLTGKTITLEVEPSDTIENVKAKIQDKEGIPPDQQRLIFAGKQLEDGRTLSDYNIQKESTLHLVLRLRGG"

    res = client.post(
        f"/api/predictions/submit/{proj.id}",
        data={"sequence_text": fasta_payload},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["submitted_count"] == 2
    assert db.query(Prediction).filter(Prediction.project_id == proj.id).count() == 2


# 3. Uploaded .pdb file produces structure_source and P-SEA or fallback SSE method label
def test_uploaded_pdb_produces_structure_source_and_sse_method():
    props = estimate_protein_properties("ACDEFG", MINI_PDB, structure_source="uploaded_pdb")
    assert props["structure_source"] == "uploaded_pdb"
    assert props["secondary_structure"]["method"] in (
        "P-SEA on 3D structure (biotite)",
        "Composition propensity (ProtParam), approximate",
    )


# 4. Negative control: random 60-aa sequence must return "No confident homolog"
def test_negative_control_random_60aa():
    rng = random.Random(12345)
    aa_list = list("ACDEFGHIKLMNPQRSTVWY")
    random_60 = "".join(rng.choice(aa_list) for _ in range(60))
    emb, _ = get_esm2_mean_embedding(random_60)
    assert emb is not None
    func = predict_function_knn(emb, get_esm2_mean_embedding)
    assert func["predicted_enzyme_class"] == "No confident homolog"
    assert func["confidence"] is None


# 5. Variant A/B default ordering: A = wild-type, B = mutant
def test_variant_ab_default_ordering(client_and_db):
    client, db = client_and_db
    user = User(email="var@example.com", hashed_password=get_password_hash("pass123"), full_name="Var User", role="researcher")
    db.add(user)
    db.commit()
    db.refresh(user)

    proj = Project(name="Variant Ordering", description="", owner_id=user.id)
    db.add(proj)
    db.commit()
    db.refresh(proj)

    p_mut = Prediction(
        project_id=proj.id,
        protein_name="Insulin_B_Chain_H10A_Mutant",
        sequence="FVNQALCGSHLVEALYLVCGERGFFYTPKT",
        input_type="fasta",
        status="completed",
    )
    p_wt = Prediction(
        project_id=proj.id,
        protein_name="Insulin_B_Chain_WildType",
        sequence="FVNQHLCGSHLVEALYLVCGERGFFYTPKT",
        input_type="fasta",
        status="completed",
    )
    db.add_all([p_mut, p_wt])
    db.commit()

    token = create_access_token({"sub": user.email})
    res = client.get(f"/api/projects/{proj.id}", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 200
    preds = res.json()["predictions"]

    slot_a = next((p for p in preds if "wild" in p["protein_name"].lower() or "wt" in p["protein_name"].lower()), preds[0])
    slot_b = next((p for p in preds if p["id"] != slot_a["id"]), None)
    assert slot_a["protein_name"] == "Insulin_B_Chain_WildType"
    assert slot_b["protein_name"] == "Insulin_B_Chain_H10A_Mutant"


# 6. Per-user project isolation: User A cannot read User B's projects (404)
def test_per_user_project_isolation(client_and_db):
    client, db = client_and_db
    user_a = User(email="usera@example.com", hashed_password=get_password_hash("pass123"), full_name="User A", role="researcher")
    user_b = User(email="userb@example.com", hashed_password=get_password_hash("pass123"), full_name="User B", role="researcher")
    db.add_all([user_a, user_b])
    db.commit()
    db.refresh(user_a)
    db.refresh(user_b)

    proj_b = Project(name="Secret Project B", description="", owner_id=user_b.id)
    db.add(proj_b)
    db.commit()
    db.refresh(proj_b)

    token_a = create_access_token({"sub": user_a.email})
    res = client.get(f"/api/projects/{proj_b.id}", headers={"Authorization": f"Bearer {token_a}"})
    assert res.status_code == 404


# 7. Owner-only deletion & cross-user delete protection (404)
def test_delete_project_and_prediction_isolation(client_and_db):
    client, db = client_and_db
    user_a = User(email="del_a@example.com", hashed_password=get_password_hash("pass123"), full_name="Del A", role="researcher")
    user_b = User(email="del_b@example.com", hashed_password=get_password_hash("pass123"), full_name="Del B", role="researcher")
    db.add_all([user_a, user_b])
    db.commit()
    db.refresh(user_a)
    db.refresh(user_b)

    proj = Project(name="Deletable Project", description="", owner_id=user_a.id)
    db.add(proj)
    db.commit()
    db.refresh(proj)

    pred = Prediction(
        project_id=proj.id,
        protein_name="Temp_Peptide",
        sequence="FVNQHLCGSHLVEALYLVCGERGFFYTPKT",
        input_type="fasta",
        status="completed",
    )
    db.add(pred)
    db.commit()
    db.refresh(pred)

    token_a = create_access_token({"sub": user_a.email})
    token_b = create_access_token({"sub": user_b.email})

    assert client.delete(f"/api/predictions/{pred.id}", headers={"Authorization": f"Bearer {token_b}"}).status_code == 404
    assert client.delete(f"/api/projects/{proj.id}", headers={"Authorization": f"Bearer {token_b}"}).status_code == 404

    res_pred = client.delete(f"/api/predictions/{pred.id}", headers={"Authorization": f"Bearer {token_a}"})
    assert res_pred.status_code == 200
    assert db.query(Prediction).filter(Prediction.id == pred.id).first() is None

    res_proj = client.delete(f"/api/projects/{proj.id}", headers={"Authorization": f"Bearer {token_a}"})
    assert res_proj.status_code == 200
    assert db.query(Project).filter(Project.id == proj.id).first() is None