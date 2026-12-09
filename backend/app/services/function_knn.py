import numpy as np
from Bio.Align import PairwiseAligner, substitution_matrices

# Curated Swiss-Prot reference proteins for ESM-2 nearest-neighbor annotation
SWISSPROT_REFS = [
    {
        "accession": "P01308",
        "entry": "INS_HUMAN",
        "sequence": "FVNQHLCGSHLVEALYLVCGERGFFYTPKT",
        "function_class": "Peptide Hormone / Secreted Regulatory Protein (Insulin Family)",
        "go_terms": [
            "GO:0005179 (Hormone activity)",
            "GO:0005576 (Extracellular region)",
            "GO:0005158 (Insulin receptor binding)",
        ],
    },
    {
        "accession": "P69905",
        "entry": "HBA_HUMAN",
        "sequence": "VLSPADKTNVKAAWGKVGAHAGEYGAEALERMFLSFPTTKTYFPHFDLSHGSAQVKGHGKKVADALTNAVAHVDDMPNALSALSDLHAHKLRVDPVNFKLLSHCLLVTLAAHLPAEFTPAVHASLDKFLASVSTVLTSKYR",
        "function_class": "Oxygen Transport / Heme-Binding Globin",
        "go_terms": [
            "GO:0019825 (Oxygen binding)",
            "GO:0020037 (Heme binding)",
            "GO:0015671 (Oxygen transport)",
        ],
    },
    {
        "accession": "P61626",
        "entry": "LYSC_HUMAN",
        "sequence": "KVFERCELARTLKRLGMDGYRGISLANWMCLAKWESGYNTRATNYNAGDRSTDYGIFQINSRYWCNDGKTPGAVNACHLSCSALLQDNIADAVACAKRVVRDPQGIRAWVAWRNRCQNRDVRQYVQGCGV",
        "function_class": "EC 3.2.1.17 — Lysozyme / Glycoside Hydrolase",
        "go_terms": [
            "GO:0003796 (Lysozyme activity)",
            "GO:0016998 (Cell wall macromolecule catabolic process)",
            "GO:0042742 (Defense response to bacterium)",
        ],
    },
    {
        "accession": "P0CG48",
        "entry": "UBC_HUMAN",
        "sequence": "MQIFVKTLTGKTITLEVEPSDTIENVKAKIQDKEGIPPDQQRLIFAGKQLEDGRTLSDYNIQKESTLHLVLRLRGG",
        "function_class": "Protein Tagging / Ubiquitin-Like Modifier",
        "go_terms": [
            "GO:0031386 (Protein tag)",
            "GO:0005515 (Protein binding)",
            "GO:0006511 (Ubiquitin-dependent protein catabolic process)",
        ],
    },
    {
        "accession": "P42212",
        "entry": "GFP_AEQVI",
        "sequence": "MSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLTLKFICTTGKLPVPWPTLVTTFSYGVQCFSRYPDHMKQHDFFKSAMPEGYVQERTIFFKDDGNYKTRAEVKFEGDTLVNRIELKGIDFKEDGNILGHKLEYNYNSHNVYIMADKQKNGIKVNFKIRHNIEDGSVQLADHYQQNTPIGDGPVLLPDNHYLSTQSALSKDPNEKRDHMVLLEFVTAAGITHGMDELYK",
        "function_class": "Bioluminescent / Fluorescent Beta-Barrel Protein",
        "go_terms": [
            "GO:0008218 (Bioluminescence)",
            "GO:0005737 (Cytoplasm)",
        ],
    },
    {
        "accession": "P24941",
        "entry": "CDK2_HUMAN",
        "sequence": "MENFQKVEKIGEGTYGVVYKARNKLTGEVVALKKIRLDTETEGVPSTAIREISLLKELNHPNIVKLLDVIHTENKLYLVFEFLHQDLKKFMDASALTGIPLPLIKSYLFQLLQGLAFCHSHRVLHRDLKPQNLLINTEGAIKLADFGLARAFGVPVRTYTHEVVTLWYRAPEILLGCKYYSTAVDIWSLGCIFAEMVTRRALFPGDSEIDQLFRIFRTLGTPDEVVWPGVTSMPDYKPSFPKWARQDFSKVVPPLDEDGRSLLSQMLHYDPNKRISAKAALAHPFFQDVTKPVPHLRL",
        "function_class": "EC 2.7.11.22 — Cyclin-Dependent Serine/Threonine Protein Kinase",
        "go_terms": [
            "GO:0004674 (Protein serine/threonine kinase activity)",
            "GO:0005524 (ATP binding)",
            "GO:0006468 (Protein phosphorylation)",
        ],
    },
]

_ref_matrix = None


def _l2_normalize(vec: np.ndarray) -> np.ndarray:
    norm = np.linalg.norm(vec)
    return vec / norm if norm > 0 else vec


def predict_function_knn(query_embedding, embed_fn, threshold: float = 0.9985):
    """Matches query ESM-2 mean embedding against Swiss-Prot references via cosine similarity."""
    global _ref_matrix
    if query_embedding is None:
        return {
            "predicted_enzyme_class": "Unknown: ESM-2 embedding unavailable",
            "confidence": None,
            "go_terms": [],
            "method": "none",
        }

    if _ref_matrix is None:
        vecs = []
        for ref in SWISSPROT_REFS:
            emb, _ = embed_fn(ref["sequence"])
            vecs.append(_l2_normalize(emb) if emb is not None else None)
        if any(v is None for v in vecs):
            return {
                "predicted_enzyme_class": "Unknown: reference index unavailable",
                "confidence": None,
                "go_terms": [],
                "method": "none",
            }
        _ref_matrix = np.vstack(vecs)

    q = _l2_normalize(query_embedding)
    sims = _ref_matrix @ q
    best_idx = int(np.argmax(sims))
    best_sim = float(sims[best_idx])

    if best_sim < threshold:
        return {
            "predicted_enzyme_class": "No confident homolog",
            "confidence": None,
            "go_terms": [],
            "method": f"Embedding-similarity transfer (approximate; max sim={best_sim:.4f} < {threshold})",
        }

    match = SWISSPROT_REFS[best_idx]
    return {
        "predicted_enzyme_class": f"{match['function_class']} [Match: {match['entry']} · {match['accession']}]",
        "confidence": round(best_sim, 4),
        "go_terms": match["go_terms"],
        "method": f"Embedding-similarity transfer (approximate; sim={best_sim:.4f})",
    }


def compute_reference_identities(query_sequence: str) -> list[dict]:
    """Computes global BLOSUM62 sequence identity (%) against the 6 curated Swiss-Prot references."""
    aligner = PairwiseAligner()
    aligner.mode = "global"
    aligner.substitution_matrix = substitution_matrices.load("BLOSUM62")
    aligner.open_gap_score = -10.0
    aligner.extend_gap_score = -0.5

    results = []
    q_seq = query_sequence.upper()
    for ref in SWISSPROT_REFS:
        r_seq = ref["sequence"].upper()
        alignment = aligner.align(q_seq, r_seq)[0]
        aligned_q, aligned_r = alignment[0], alignment[1]
        matches = sum(1 for a, b in zip(aligned_q, aligned_r) if a == b and a != "-")
        aln_len = len(aligned_q)
        identity_pct = round((matches / aln_len) * 100, 1) if aln_len > 0 else 0.0
        results.append({
            "accession": ref["accession"],
            "entry": ref["entry"],
            "function_class": ref["function_class"],
            "sequence_identity": f"{identity_pct}%",
            "identity_val": identity_pct,
        })

    results.sort(key=lambda x: x["identity_val"], reverse=True)
    return results