# ProteinSight AI — Computational Structural Biology & Property Estimation Platform

**ProteinSight AI** is a full-stack bioinformatics web application that analyzes protein amino acid sequences (5–400 aa) and uploaded 3D structures (`.pdb` / `.cif`) to estimate 3D coordinates, biophysical stability, aqueous solubility, secondary structure composition, sequence motifs, global pairwise sequence identity against reference prototypes, and single-point variant mutation effects.

---

## System Architecture

```text
┌───────────────────────────┐      REST / JWT       ┌────────────────────────────────────────┐
│   React 18 + Vite + MUI   │ ◄───────────────────► │         FastAPI Backend (Python)        │
│   3Dmol.js WebGL Viewer   │                       │  SQLAlchemy ORM (SQLite / PostgreSQL)  │
└───────────────────────────┘                       └───────────────────┬────────────────────┘
                                                                        │
                        ┌───────────────────────────────┬───────────────┴────────────────┐
                        ▼                               ▼                                ▼
         ┌─────────────────────────────┐ ┌─────────────────────────────┐  ┌─────────────────────────────┐
         │   3D Structure & Geometry   │ │   ESM-2 (8M) Property Heads │  │  Sequence & Export Engines  │
         │ • Meta ESMFold Atlas API    │ │ • RidgeCV Solubility (eSOL) │  │ • Biopython ProtParam       │
         │ • Biotite P-SEA (3D SSE)    │ │ • Swiss-Prot Cosine kNN     │  │ • PROSITE & BLOSUM62 Align  │
         │ • pLDDT B-Factor PDB Export │ │ • Masked-Marginal ΔLogP     │  │ • ReportLab + Matplotlib PDF│
         └─────────────────────────────┘ └─────────────────────────────┘  └─────────────────────────────┘
```

---

## Key Features

1. **Authentication, Project Isolation & Lifecycle Management:** JWT-based registration and login (`Researcher` and `Admin` roles), per-user project isolation (`404` on cross-user reads or deletes), owner-only `DELETE` endpoints for projects and predictions (with disk cleanup), batch multi-FASTA ingestion, and searchable prediction history.
2. **3D Structure Prediction & Upload:** Fetches 3D atomic coordinates from the Meta ESMFold Atlas API (with an explicit approximate alpha-helical backbone fallback if unreachable) or parses user-uploaded `.pdb` / `.cif` files.
3. **Biophysical & ML Property Estimation:**
   * **Aqueous Solubility (`0–100`):** `RidgeCV` linear probe trained on mean-pooled `facebook/esm2_t6_8M_UR50D` embeddings of full-length *E. coli* K-12 proteins from the eSOL database (Niwa et al., 2009), with Kyte–Doolittle GRAVY fallback.
   * **Stability (`0–100`):** Guruprasad instability-index scoring via Biopython `ProtParam`.
   * **Secondary Structure (`% Helix / Sheet / Coil`):** 3D coordinate-derived P-SEA assignment via `biotite.structure.annotate_sse`, falling back to `ProtParam` composition propensity (`"Composition propensity (ProtParam), approximate"`) when 3D geometry is unavailable or unassigned.
   * **Function & GO-Term Transfer:** Cosine nearest-neighbor matching against 6 curated Swiss-Prot reference proteins (`INS_HUMAN`, `HBA_HUMAN`, `LYSC_HUMAN`, `UBC_HUMAN`, `GFP_AEQVI`, `CDK2_HUMAN`) at `threshold = 0.9985`.
   * **Reference Sequence Identity:** Global `BLOSUM62` pairwise alignment (`Bio.Align.PairwiseAligner`) comparing the query against the 6 built-in Swiss-Prot reference proteins.
4. **Interactive 3D Viewer & Variant Comparison:**
   * Accessible WebGL `3Dmol.js` viewer supporting **Confidence (pLDDT)**, **Hydrophobicity (Kyte–Doolittle)**, and **Secondary Structure** color modes with per-residue hover inspection.
   * Side-by-side Wild-Type vs. Mutant comparison computing per-substitution **ESM-2 (`facebook/esm2_t6_8M_UR50D`) masked-marginal log-likelihood deltas ($\Delta\text{LogP}$)** via `AutoModelForMaskedLM`.
5. **Exports & Admin Telemetry:** Downloads pLDDT-annotated `.pdb` files, structured `.pdf` summary reports with an embedded PCA-projected C$\alpha$ backbone trace PNG, and live held-out validation metrics from `solubility_metrics.json` in the Admin Analytics dashboard.

---

## Verified Benchmarks & Calibration

### 1. Held-Out Solubility Model (`solubility_metrics.json`)
| Target Property | Dataset & Filtering | Embedding Backbone | Split (`Train / Test`) | Spearman $\rho$ | Pearson $r$ |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **Aqueous Solubility** | eSOL *E. coli* K-12 filtered to `5–400` aa (`2,005` of `3,198` entries, Niwa et al., 2009) | `facebook/esm2_t6_8M_UR50D` | `1,604 / 401` | **0.6915** | **0.6807** |

### 2. Function kNN Calibration & Held-Out Homolog Test (`threshold = 0.9985`)
* **Negative Control Calibration:** Evaluated against 20 composition-preserved shuffled controls derived from the 6 reference proteins (`mean max cosine similarity = 0.9791`, `max = 0.9979`, `99th percentile = 0.9979`).
* **Held-Out Homolog & Unrelated Evaluation (`threshold = 0.9985`):**

| Category | Protein (UniProt Accession) | Length | Top Reference & Max Cosine | Outcome | Predicted Class |
| :--- | :--- | :---: | :--- | :---: | :--- |
| **Reference Match** | Human Insulin B-Chain Wild-Type (`INS_HUMAN`, `P01308`) | 30 aa | `INS_HUMAN` (`1.000000`) | **ACCEPT** | `Peptide Hormone / Secreted Regulatory Protein (Insulin Family)` |
| **Point Mutant** | Human Insulin B-Chain Helix-Breaker Mutant | 30 aa | `INS_HUMAN` (`< 0.9985`) | **ABSTAIN** | `No confident homolog` |
| **Held-Out Homolog** | Mouse Insulin-1 full precursor (`P01325`) | 108 aa | `INS_HUMAN` (`0.955153`) | **ABSTAIN** | `No confident homolog` |
| **Held-Out Homolog** | Hen Egg-White Lysozyme (`P00698`) | 147 aa | `LYSC_HUMAN` (`0.9770`) | **ABSTAIN** | `No confident homolog` |
| **Held-Out Homolog** | Yeast Polyubiquitin full precursor (`P0CG63`) | 381 aa | `UBC_HUMAN` (`0.1620`) | **ABSTAIN** | `No confident homolog` |
| **Held-Out Homolog** | Yeast Ubiquitin monomer (`P0CG63[:76]`) | 76 aa | `UBC_HUMAN` (`0.9966`) | **ABSTAIN** | `No confident homolog` |
| **Unrelated** | Human Myoglobin (`P02144`) | 154 aa | `GFP_AEQVI` (`0.955178`) | **ABSTAIN** | `No confident homolog` |
| **Unrelated** | Bovine Cationic Trypsin (`P00760`) | 246 aa | `0.6471` | **ABSTAIN** | `No confident homolog` |
| **Unrelated** | Human Calmodulin-1 (`P0DP23`) | 149 aa | `0.7953` | **ABSTAIN** | `No confident homolog` |

### 3. Automated Test Suite (`pytest`)
7 integration and unit tests in `backend/tests/test_pipeline.py` (`7 passed`):
1. Sequence validation (`5–400` aa, canonical 20 amino acids)
2. Multi-FASTA batch upload creating multiple `Prediction` rows
3. Uploaded `.pdb` structure source and P-SEA / composition fallback SSE labeling
4. Random 60-aa negative control abstaining with `"No confident homolog"`
5. Variant A/B default ordering (`A` = Wild-Type, `B` = Mutant)
6. Per-user project isolation (`404` on unauthorized access)
7. Owner-only project and prediction deletion with cross-user `404` protection

---

## Methods, Scope & Limitations

### Specification Coverage Summary
* **Implemented & Verified:** JWT authentication (`Researcher` / `Admin`), per-user project isolation and owner-only `DELETE` endpoints (`pytest` verified), FASTA/PDB upload and multi-FASTA batching, Meta ESMFold 3D coordinate retrieval, Biotite P-SEA / ProtParam secondary structure, Guruprasad instability index, eSOL-trained `RidgeCV` aqueous solubility ($\rho = 0.6915$, $n_{\text{test}} = 401$), interactive `3Dmol.js` viewer with confidence/hydrophobicity/SSE overlays and residue hover inspection, PROSITE regex motif detection, side-by-side variant comparison with ESM-2 masked-marginal $\Delta\text{LogP}$, PDF export with embedded C$\alpha$ trace graphic, annotated `.pdb` export, Admin telemetry (solubility metrics), and a baseline WCAG/ARIA accessibility pass.
* **Partially Implemented:**
  * *Binding / Active Sites:* Sequence-level catalytic-pair heuristic (`H, D, E, S, C, K, R, Y`) and PROSITE regex matching only (not a trained 3D pocket predictor).
  * *Function / GO Classification:* Cosine kNN (`threshold = 0.9985`) transfers annotations only for near-identical matches to the 6 built-in Swiss-Prot proteins; cross-species homologs abstain because mean-pooled 8M ESM-2 embeddings exhibit high baseline cosine similarity (`0.9538–0.9979`) across unrelated proteins of similar composition.
  * *Homolog Comparison:* Computes global `BLOSUM62` pairwise sequence identity against the 6 built-in Swiss-Prot reference proteins only; external database search and 3D structural superposition (`RMSD` / `TM-score`) are not implemented.
* **Not Implemented in This Version:**
  * *Evolutionary MSA Generation:* External MMseqs2 / Clustal alignment is not implemented (`tasks.py` emits a single-sequence query header, and the UI displays an explicit notice).
  * *Distributed Workers, Cloud Storage & GPU Deployment:* Celery, Redis, PostgreSQL, S3, and AWS GPU hosting are not running; the app executes via FastAPI `BackgroundTasks`, SQLite (`protein_ai.db`), and local disk storage. Docker files (`backend/Dockerfile`, `frontend/Dockerfile`, `docker-compose.yml`) are provided as untested container definitions.
  * *CASP-Scale Structural Benchmarks & Load Testing:* Not performed.
* **Solubility Domain Shift:** The `RidgeCV` solubility probe is trained on cell-free *E. coli* K-12 expression data (`eSOL`, filtered to `5–400` aa). Predictions on eukaryotic secreted proteins, membrane proteins, or short peptides (<50 aa) represent approximate relative solubility estimates rather than *in vivo* yields.

---

## Local Setup & Execution

### 1. Backend (FastAPI + PyTorch + ESM-2)
```bash
cd backend
python -m venv ../venv
# Windows PowerShell:
..\venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend (React + Vite + Material UI)
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` in your browser.

### 3. Running Automated Tests
```bash
cd backend
python -m pytest -v
```