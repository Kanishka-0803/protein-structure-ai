import io
import os
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from reportlab.lib.pagesizes import letter
from reportlab.lib import colors
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, Image
from reportlab.lib.styles import getSampleStyleSheet
from ..core.config import settings


def _render_ca_trace_png(prediction) -> io.BytesIO | None:
    """Renders a 2D PCA projection of the 3D C-alpha backbone trace from the saved PDB file."""
    if not prediction.pdb_file_path:
        return None
    rel_path = prediction.pdb_file_path.replace("/storage/", "")
    full_path = os.path.join(settings.STORAGE_DIR, rel_path)
    if not os.path.exists(full_path):
        return None

    coords, bfactors = [], []
    with open(full_path, "r") as f:
        for line in f:
            if line.startswith("ATOM") and line[12:16].strip() == "CA" and len(line) >= 66:
                try:
                    x = float(line[30:38])
                    y = float(line[38:46])
                    z = float(line[46:54])
                    b = float(line[60:66])
                    coords.append((x, y, z))
                    bfactors.append(b)
                except ValueError:
                    continue

    if len(coords) < 2:
        return None

    pts = np.array(coords)
    pts_centered = pts - pts.mean(axis=0)
    _, _, vh = np.linalg.svd(pts_centered, full_matrices=False)
    proj = pts_centered @ vh[:2].T

    fig, ax = plt.subplots(figsize=(5.5, 2.8), dpi=150)
    ax.plot(proj[:, 0], proj[:, 1], color="#94a3b8", linewidth=1.5, zorder=1)
    has_plddt = max(bfactors) > 0
    color_vals = bfactors if has_plddt else list(range(1, len(pts) + 1))
    sc = ax.scatter(
        proj[:, 0],
        proj[:, 1],
        c=color_vals,
        cmap="viridis" if has_plddt else "plasma",
        s=32,
        zorder=2,
        edgecolors="white",
        linewidths=0.4,
    )
    cbar = plt.colorbar(sc, ax=ax, pad=0.02)
    cbar.set_label("pLDDT Confidence" if has_plddt else "Residue Index", fontsize=8)
    cbar.ax.tick_params(labelsize=7)
    ax.set_title(f"{prediction.protein_name} — Cα Backbone Projection", fontsize=9.5, fontweight="bold")
    ax.set_xlabel("PC1 (Å)", fontsize=8)
    ax.set_ylabel("PC2 (Å)", fontsize=8)
    ax.tick_params(labelsize=7)
    ax.grid(True, linestyle="--", alpha=0.3)
    fig.tight_layout()

    img_buf = io.BytesIO()
    fig.savefig(img_buf, format="png")
    plt.close(fig)
    img_buf.seek(0)
    return img_buf


def build_prediction_pdf(prediction) -> bytes:
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=letter)
    styles = getSampleStyleSheet()
    elements = []

    res = prediction.results_json or {}
    bio = res.get("biophysical_metrics", {})
    ss = res.get("secondary_structure", {})
    func = res.get("function_classification", {})

    elements.append(Paragraph("AI-Based Protein Structure Property Estimation Report", styles["Title"]))
    elements.append(Spacer(1, 12))
    elements.append(Paragraph(f"<b>Protein Target:</b> {prediction.protein_name}", styles["Normal"]))
    elements.append(
        Paragraph(
            f"<b>Sequence Length:</b> {res.get('sequence_length', len(prediction.sequence))} aa | "
            f"<b>AI Backbone:</b> {res.get('model_used', 'ESM-2')} | "
            f"<b>Structure Source:</b> {res.get('structure_source', 'N/A')}",
            styles["Normal"],
        )
    )
    elements.append(Paragraph(f"<b>Predicted Function:</b> {func.get('predicted_enzyme_class', 'N/A')}", styles["Normal"]))
    elements.append(Spacer(1, 12))

    # Embed rendered C-alpha structure projection if PDB exists
    trace_buf = _render_ca_trace_png(prediction)
    if trace_buf is not None:
        elements.append(Image(trace_buf, width=420, height=214))
        elements.append(Spacer(1, 12))

    # Summary Table
    table_data = [
        ["Property Metric", "Predicted Value", "Method / Interpretation"],
        ["Molecular Weight", f"{bio.get('molecular_weight_da', 'N/A')} Da", "Physicochemical mass"],
        ["Isoelectric Point (pI)", str(bio.get("isoelectric_point", "N/A")), "Net neutral charge pH"],
        [
            "Stability Score",
            f"{bio.get('stability_score', 'N/A')} / 100",
            f"{bio.get('stability_label', '')} ({bio.get('stability_method', 'Guruprasad II')})",
        ],
        [
            "Solubility Score",
            f"{bio.get('solubility_score', 'N/A')} / 100",
            f"{bio.get('solubility_label', '')} — {bio.get('solubility_method', '')}",
        ],
        [
            "Secondary Structure",
            f"H: {ss.get('helix_percent', 0)}% | E: {ss.get('sheet_percent', 0)}% | C: {ss.get('coil_percent', 0)}%",
            ss.get("method", "Helix / Sheet / Coil"),
        ],
    ]
    t = Table(table_data, colWidths=[140, 150, 220])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("PADDING", (0, 0), (-1, -1), 6),
    ]))
    elements.append(t)
    elements.append(Spacer(1, 16))

    # Candidate Functional Residues
    elements.append(Paragraph("<b>Candidate Functional Residues (Heuristic):</b>", styles["Heading3"]))
    sites = res.get("binding_sites", [])[:8]
    if sites:
        site_rows = [["Residue #", "Amino Acid", "Annotation"]]
        for s in sites:
            site_rows.append([str(s["residue_index"]), s["amino_acid"], s["site_type"]])
        st = Table(site_rows, colWidths=[90, 90, 330])
        st.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f766e")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
            ("PADDING", (0, 0), (-1, -1), 5),
        ]))
        elements.append(st)
    else:
        elements.append(Paragraph("No adjacent catalytic-motif candidate pairs detected.", styles["Normal"]))

    doc.build(elements)
    buffer.seek(0)
    return buffer.read()