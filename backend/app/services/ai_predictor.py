import io
import re
import math
import time
from pathlib import Path
import numpy as np
import requests
import torch
import urllib3
from Bio.SeqUtils.ProtParam import ProteinAnalysis
from .function_knn import predict_function_knn

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

VALID_AA = set("ACDEFGHIKLMNPQRSTVWY")
MAX_LEN = 400
ESM_NAME = "facebook/esm2_t6_8M_UR50D"
ARTIFACTS = Path(__file__).resolve().parent.parent / "ml_artifacts"

_esm_tokenizer = None
_esm_model = None


def clean_sequence(seq: str) -> str:
    seq = re.sub(r"\s+", "", seq).upper()
    bad = sorted(set(seq) - VALID_AA)
    if bad:
        raise ValueError(f"Unsupported residues: {bad}")
    if not 5 <= len(seq) <= MAX_LEN:
        raise ValueError(f"Length must be 5-{MAX_LEN} aa (got {len(seq)})")
    return seq


def get_esm2_mean_embedding(sequence: str):
    """Returns (mean_embedding ndarray | None, model_name | None). No fake surrogate."""
    global _esm_tokenizer, _esm_model
    try:
        from transformers import AutoTokenizer, AutoModel
        if _esm_model is None:
            _esm_tokenizer = AutoTokenizer.from_pretrained(ESM_NAME)
            _esm_model = AutoModel.from_pretrained(ESM_NAME).eval()
        inp = _esm_tokenizer(sequence, return_tensors="pt")
        with torch.no_grad():
            h = _esm_model(**inp).last_hidden_state[0, 1:-1]
        return h.mean(0).numpy(), ESM_NAME
    except Exception:
        return None, None


def predict_3d_structure_esmfold(sequence: str):
    """Returns (pdb_text, source) where source is 'esmfold' or 'fallback'."""
    sequence = clean_sequence(sequence)
    for attempt in range(3):
        try:
            res = requests.post(
                "https://api.esmatlas.com/foldSequence/v1/pdb/",
                data=sequence,
                headers={"Content-Type": "text/plain"},
                timeout=35,
                verify=False,
            )
            if res.status_code == 200 and "ATOM" in res.text:
                return res.text, "esmfold"
        except Exception as e:
            print(f"[ESMFold attempt {attempt + 1}/3] failed: {e}")
        time.sleep(1.5)

    lines = ["HEADER    APPROXIMATE BACKBONE - NOT A PREDICTION"]
    aa_3 = {
        "A": "ALA", "C": "CYS", "D": "ASP", "E": "GLU", "F": "PHE",
        "G": "GLY", "H": "HIS", "I": "ILE", "K": "LYS", "L": "LEU",
        "M": "MET", "N": "ASN", "P": "PRO", "Q": "GLN", "R": "ARG",
        "S": "SER", "T": "THR", "V": "VAL", "W": "TRP", "Y": "TYR",
    }
    for i, aa in enumerate(sequence, start=1):
        resname = aa_3.get(aa, "ALA")
        angle = i * 100.0 * math.pi / 180.0
        x = round(2.3 * math.cos(angle), 3)
        y = round(2.3 * math.sin(angle), 3)
        z = round(i * 1.5, 3)
        plddt = 0.0
        lines.append(
            f"ATOM  {i:5d}  CA  {resname} A{i:4d}    {x:8.3f}{y:8.3f}{z:8.3f}  1.00{plddt:6.2f}           C"
        )
    lines.append("END")
    return "\n".join(lines), "fallback"


def plddt_per_residue(pdb_text: str, n: int):
    vals = {}
    for line in pdb_text.splitlines():
        if line.startswith("ATOM") and line[12:16].strip() == "CA":
            vals[int(line[22:26])] = float(line[60:66])
    if not vals:
        return [None] * n
    scale = 100.0 if max(vals.values()) <= 1.0 else 1.0
    return [round(vals[i] * scale, 1) if i in vals else None for i in range(1, n + 1)]


def ss_from_pdb(pdb_text: str, n: int):
    """P-SEA secondary structure from 3D coordinates via biotite. Returns dict or None."""
    try:
        import biotite.structure as struc
        import biotite.structure.io.pdb as pdbio
        atoms = pdbio.PDBFile.read(io.StringIO(pdb_text)).get_structure(model=1)
        atoms = atoms[struc.filter_amino_acids(atoms)]
        sse = struc.annotate_sse(atoms)
        if len(sse) != n or ((sse == "a").sum() == 0 and (sse == "b").sum() == 0):
            return None
        h = round(100 * float((sse == "a").sum()) / n, 1)
        b = round(100 * float((sse == "b").sum()) / n, 1)
        return {
            "helix": h,
            "sheet": b,
            "coil": round(max(0.0, 100.0 - h - b), 1),
            "per_residue": ["H" if s == "a" else "E" if s == "b" else "C" for s in sse],
        }
    except Exception:
        return None


def ml_solubility(embedding):
    path = ARTIFACTS / "solubility_head.joblib"
    if embedding is None or not path.exists():
        return None
    import joblib
    return float(np.clip(joblib.load(path).predict(embedding.reshape(1, -1))[0] * 100, 0, 100))


def estimate_protein_properties(sequence: str, pdb_text: str, structure_source: str = "esmfold"):
    sequence = clean_sequence(sequence)
    n = len(sequence)
    analysed = ProteinAnalysis(sequence)
    mw = round(analysed.molecular_weight(), 2)
    pi = round(analysed.isoelectric_point(), 2)
    instability = round(analysed.instability_index(), 2)
    gravy = round(analysed.gravy(), 3)
    aromaticity = round(analysed.aromaticity(), 3)

    emb, model_used = get_esm2_mean_embedding(sequence)
    has_real_3d = structure_source in ("esmfold", "uploaded_pdb")
    plddt = plddt_per_residue(pdb_text, n) if structure_source == "esmfold" else [None] * n

    # Structure-derived secondary structure (P-SEA) with ProtParam composition fallback
    sse = ss_from_pdb(pdb_text, n) if has_real_3d else None
    if sse:
        helix_pct, sheet_pct, coil_pct = sse["helix"], sse["sheet"], sse["coil"]
        ss_per_res = sse["per_residue"]
        ss_method = "P-SEA on 3D structure (biotite)"
    else:
        hf, _, sf = analysed.secondary_structure_fraction()
        helix_pct = round(hf * 100, 1)
        sheet_pct = round(sf * 100, 1)
        coil_pct = round(max(0.0, 100.0 - helix_pct - sheet_pct), 1)
        ss_per_res = [None] * n
        ss_method = "Composition propensity (ProtParam), approximate"

    # Stability & Solubility
    stability_score = round(max(10.0, min(98.0, 100.0 - instability * 0.85)), 1)
    hydropathy_sol = round(max(12.0, min(97.0, 62.0 - gravy * 18.0)), 1)
    ml_sol = ml_solubility(emb)
    solubility_score = round(ml_sol, 1) if ml_sol is not None else hydropathy_sol
    sol_method = (
        "ML estimate (trained on full-length E. coli proteins)"
        if ml_sol is not None
        else "Hydropathy-based estimate (GRAVY)"
    )
    solubility_label = (
        "High Solubility" if solubility_score > 70
        else "Moderate Solubility" if solubility_score >= 40
        else "Low Solubility"
    )

    # Residue-level metrics & heuristic functional candidates
    kyte_doolittle = {
        "I": 4.5, "V": 4.2, "L": 3.8, "F": 2.8, "C": 2.5, "M": 1.9, "A": 1.8,
        "G": -0.4, "T": -0.7, "S": -0.8, "W": -0.9, "Y": -1.3, "P": -1.6,
        "H": -3.2, "E": -3.5, "Q": -3.5, "D": -3.5, "N": -3.5, "K": -3.9, "R": -4.5,
    }
    catalytic = set("HDESCKRY")
    residues_detail, candidate_sites = [], []
    for idx, aa in enumerate(sequence):
        residues_detail.append({
            "index": idx + 1,
            "aa": aa,
            "secondary_structure": ss_per_res[idx],
            "confidence": plddt[idx],
            "hydrophobicity": kyte_doolittle[aa],
        })
        if aa in catalytic and idx > 0 and sequence[idx - 1] in catalytic:
            candidate_sites.append({
                "residue_index": idx + 1,
                "amino_acid": aa,
                "site_type": "Candidate functional residue (heuristic)",
            })

    # Domain & Structural Motif Detection (PROSITE-style patterns)
    motif_patterns = [
        ("N-Glycosylation Site", r"N[^P][ST][^P]"),
        ("Protein Kinase C Phosphorylation", r"[ST].[RK]"),
        ("ATP/GTP-Binding P-Loop Motif", r"[AG].{4}GK[ST]"),
        ("C2H2 Zinc-Finger Domain Signature", r"C.{2,4}C.{12}H.{3,5}H"),
        ("RGD Cell-Attachment Motif", r"RGD"),
    ]
    detected_motifs = []
    for name, pattern in motif_patterns:
        for match in re.finditer(pattern, sequence):
            detected_motifs.append({
                "motif_name": name,
                "start": match.start() + 1,
                "end": match.end(),
                "matched_sequence": match.group(),
            })

    function = predict_function_knn(emb, get_esm2_mean_embedding)

    return {
        "model_used": model_used or "ESM-2 unavailable",
        "structure_source": structure_source,
        "sequence_length": n,
        "biophysical_metrics": {
            "molecular_weight_da": mw,
            "isoelectric_point": pi,
            "instability_index": instability,
            "stability_score": stability_score,
            "stability_label": "Stable" if stability_score >= 60 else "Unstable",
            "stability_method": "Instability-index based (Guruprasad)",
            "gravy_hydrophobicity": gravy,
            "aromaticity": aromaticity,
            "solubility_score": solubility_score,
            "solubility_label": solubility_label,
            "solubility_method": sol_method,
        },
        "secondary_structure": {
            "helix_percent": helix_pct,
            "sheet_percent": sheet_pct,
            "coil_percent": coil_pct,
            "method": ss_method,
        },
        "function_classification": function,
        "binding_sites": candidate_sites[:15],
        "detected_motifs": detected_motifs,
        "residues": residues_detail,
    }


def annotate_pdb_with_properties(pdb_text: str, residues_detail: list) -> str:
    """Writes predicted pLDDT confidence into the B-factor column of the PDB file."""
    conf_map = {r["index"]: r["confidence"] for r in residues_detail if r.get("confidence") is not None}
    annotated_lines = [
        "REMARK   1 ANNOTATED BY PROTEINSIGHT AI STRUCTURE ENGINE",
        "REMARK   2 B-FACTOR COLUMN CONTAINS PER-RESIDUE PLDDT CONFIDENCE (0-100)",
    ]
    for line in pdb_text.splitlines():
        if line.startswith(("ATOM", "HETATM")) and len(line) >= 66:
            try:
                res_seq = int(line[22:26].strip())
                score = conf_map.get(res_seq, 0.0)
                line = f"{line[:60]}{score:6.2f}{line[66:]}"
            except ValueError:
                pass
        annotated_lines.append(line)
    return "\n".join(annotated_lines)