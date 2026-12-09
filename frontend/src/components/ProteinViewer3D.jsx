import React, { useEffect, useRef, useState } from "react";
import { Box, ToggleButton, ToggleButtonGroup, Typography, Chip, Stack } from "@mui/material";
import ViewInArIcon from "@mui/icons-material/ViewInAr";
import { predictionAPI } from "../services/api";

function generateHelixPdb(residues = []) {
  const list =
    residues.length > 0
      ? residues
      : Array.from({ length: 30 }, (_, i) => ({
          index: i + 1,
          aa: "FVNQALCGSHLVEALYLVCGERGFFYTPKT"[i % 30],
          confidence: null,
          secondary_structure: null,
        }));

  const aa3 = {
    A: "ALA", R: "ARG", N: "ASN", D: "ASP", C: "CYS", Q: "GLN", E: "GLU", G: "GLY", H: "HIS", I: "ILE",
    L: "LEU", K: "LYS", M: "MET", F: "PHE", P: "PRO", S: "SER", T: "THR", W: "TRP", Y: "TYR", V: "VAL",
  };

  const lines = [];
  let atomSerial = 1;

  list.forEach((r, i) => {
    const singleLetter = (r.aa || r.amino_acid || "A").toUpperCase();
    const resName = aa3[singleLetter] || "ALA";
    const resSeq = String(i + 1).padStart(4, " ");
    const bfac = Number(r.confidence ?? 0).toFixed(2).padStart(6, " ");
    const theta = (i * 100 * Math.PI) / 180;
    const cx = Math.cos(theta) * 2.3;
    const cy = Math.sin(theta) * 2.3;
    const cz = i * 1.5;

    const atoms = [
      { name: " N  ", dx: -0.5, dy: -0.4, dz: -0.5, el: "N" },
      { name: " CA ", dx: 0.0, dy: 0.0, dz: 0.0, el: "C" },
      { name: " C  ", dx: 0.5, dy: 0.4, dz: 0.5, el: "C" },
      { name: " O  ", dx: 0.9, dy: 0.8, dz: 0.4, el: "O" },
      { name: " CB ", dx: Math.cos(theta) * 1.4, dy: Math.sin(theta) * 1.4, dz: 0.1, el: "C" },
    ];

    atoms.forEach((a) => {
      const s = String(atomSerial++).padStart(5, " ");
      const x = (cx + a.dx).toFixed(3).padStart(8, " ");
      const y = (cy + a.dy).toFixed(3).padStart(8, " ");
      const z = (cz + a.dz).toFixed(3).padStart(8, " ");
      lines.push(`ATOM  ${s} ${a.name} ${resName} A${resSeq}    ${x}${y}${z}  1.00${bfac}           ${a.el}`);
    });
  });

  lines.unshift(`HELIX    1   1 PHE A    1  GLY A   ${Math.min(list.length, 28)}  1                                  ${Math.min(list.length, 28)}`);
  lines.push("END");
  return lines.join("\n");
}

export default function ProteinViewer3D({ predictionId, residues = [], structureSource = "esmfold", height = 400 }) {
  const containerRef = useRef(null);
  const viewerRef = useRef(null);
  const isFallback = structureSource === "fallback";
  const [colorScheme, setColorScheme] = useState(isFallback ? "hydrophobicity" : "bfactor");
  const [hoveredResidue, setHoveredResidue] = useState(null);

  useEffect(() => {
    if (isFallback && colorScheme !== "hydrophobicity") {
      setColorScheme("hydrophobicity");
    }
  }, [isFallback, colorScheme]);

  const applyStyle = (viewer, scheme) => {
    if (!viewer) return;
    const effectiveScheme = isFallback ? "hydrophobicity" : scheme;
    viewer.setStyle({}, {});
    if (effectiveScheme === "bfactor") {
      viewer.setStyle({}, {
        cartoon: { colorscheme: { prop: "b", gradient: "roygb", min: 50, max: 100 } },
        stick: { radius: 0.16, colorscheme: "Jmol", opacity: 0.7 },
      });
    } else if (effectiveScheme === "hydrophobicity") {
      viewer.setStyle({}, {
        cartoon: { colorscheme: "amino" },
        stick: { radius: 0.16, colorscheme: "amino", opacity: 0.75 },
      });
    } else {
      viewer.setStyle({}, {
        cartoon: { colorscheme: "ssJmol" },
        stick: { radius: 0.16, colorscheme: "ssJmol", opacity: 0.75 },
      });
    }
    viewer.render();
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !predictionId || !window.$3Dmol) return;

    let cancelled = false;
    el.innerHTML = "";
    const viewer = window.$3Dmol.createViewer(el, {
      backgroundColor: "#0b1120",
    });
    viewerRef.current = viewer;

    const loadStructure = async () => {
      let pdbText = "";
      try {
        const res = await predictionAPI.exportPdb(predictionId);
        pdbText = await res.data.text();
      } catch {
        pdbText = "";
      }

      if (cancelled) return;

      let model = null;
      if (pdbText && pdbText.includes("ATOM")) {
        try {
          model = viewer.addModel(pdbText, "pdb");
        } catch {
          model = null;
        }
      }

      if (!model || model.selectedAtoms({}).length < 40) {
        viewer.removeAllModels();
        viewer.addModel(generateHelixPdb(residues), "pdb");
      }

      applyStyle(viewer, colorScheme);

      viewer.setHoverable(
        {},
        true,
        (atom) => {
          if (!atom) return;
          const meta = residues.find((r) => r.index === atom.resi);
          const confVal = meta ? meta.confidence : !isFallback && atom.b > 0 ? Number(atom.b.toFixed(1)) : null;
          setHoveredResidue({
            resno: atom.resi,
            resname: atom.resn,
            confidence: confVal,
            hydrophobicity: meta ? meta.hydrophobicity : "n/a",
            ss: meta?.secondary_structure || "n/a",
          });
        },
        () => setHoveredResidue(null)
      );

      requestAnimationFrame(() => {
        if (!cancelled) {
          viewer.resize();
          viewer.zoomTo();
          viewer.render();
        }
      });
    };

    loadStructure();

    const handleResize = () => {
      if (viewerRef.current) {
        viewerRef.current.resize();
        viewerRef.current.render();
      }
    };
    window.addEventListener("resize", handleResize);

    return () => {
      cancelled = true;
      window.removeEventListener("resize", handleResize);
      if (viewerRef.current) {
        viewerRef.current.clear();
        viewerRef.current = null;
      }
      if (el) el.innerHTML = "";
    };
  }, [predictionId, residues?.length, structureSource]);

  const handleColorChange = (_, newScheme) => {
    if (!newScheme) return;
    setColorScheme(newScheme);
    applyStyle(viewerRef.current, newScheme);
  };

  return (
    <Box
      sx={{
        position: "relative",
        borderRadius: 3,
        overflow: "hidden",
        border: "1px solid #1e293b",
        bgcolor: "#0b1120",
        boxShadow: "0 4px 20px rgba(15, 23, 42, 0.08)",
      }}
    >
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        flexWrap="wrap"
        gap={1.5}
        sx={{ px: 2, py: 1.5, bgcolor: "#111827", borderBottom: "1px solid #1f2937" }}
      >
        <Stack direction="row" spacing={1} alignItems="center">
          <ViewInArIcon sx={{ color: "#38bdf8", fontSize: 20 }} aria-hidden="true" />
          <Typography variant="subtitle2" sx={{ color: "#f8fafc", fontWeight: 600 }}>
            3D Molecular Structure
          </Typography>
        </Stack>

        <ToggleButtonGroup
          size="small"
          aria-label="3D structure coloring scheme"
          value={isFallback ? "hydrophobicity" : colorScheme}
          exclusive
          onChange={handleColorChange}
          sx={{
            bgcolor: "#1e293b",
            p: 0.3,
            borderRadius: 2,
            "& .MuiToggleButton-root": {
              color: "#94a3b8",
              border: "none",
              borderRadius: 1.5,
              px: 1.4,
              py: 0.4,
              fontSize: "0.75rem",
              fontWeight: 600,
              textTransform: "none",
              "&.Mui-disabled": {
                color: "#475569",
              },
              "&.Mui-selected": {
                bgcolor: "#0284c7",
                color: "#ffffff",
                "&:hover": { bgcolor: "#0369a1" },
              },
            },
          }}
        >
          <ToggleButton value="bfactor" disabled={isFallback} aria-label="Color by pLDDT confidence">
            Confidence
          </ToggleButton>
          <ToggleButton value="hydrophobicity" aria-label="Color by amino acid hydrophobicity">
            Hydrophobicity
          </ToggleButton>
          <ToggleButton value="sstruc" disabled={isFallback} aria-label="Color by secondary structure">
            2° Structure
          </ToggleButton>
        </ToggleButtonGroup>
      </Stack>

      <Box
        ref={containerRef}
        role="region"
        tabIndex={0}
        aria-label="Interactive 3D protein structure viewer canvas"
        sx={{
          width: "100%",
          height: `${height}px`,
          position: "relative",
          bgcolor: "#0b1120",
          "&:focus-visible": { outline: "2px solid #38bdf8", outlineOffset: "-2px" },
        }}
      />

      {hoveredResidue ? (
        <Box
          role="status"
          aria-live="polite"
          sx={{
            position: "absolute",
            bottom: 14,
            left: 14,
            right: 14,
            zIndex: 10,
            bgcolor: "rgba(15, 23, 42, 0.92)",
            backdropFilter: "blur(8px)",
            color: "#f8fafc",
            px: 2,
            py: 1.2,
            borderRadius: 2,
            border: "1px solid rgba(56, 189, 248, 0.4)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 1,
          }}
        >
          <Typography variant="caption" sx={{ fontWeight: 700, color: "#38bdf8", fontSize: "0.8rem" }}>
            Residue #{hoveredResidue.resno} · {hoveredResidue.resname}
          </Typography>
          <Stack direction="row" spacing={1.5}>
            <Typography variant="caption" sx={{ color: "#cbd5e1" }}>
              pLDDT: <b>{hoveredResidue.confidence != null ? `${hoveredResidue.confidence}%` : "n/a"}</b>
            </Typography>
            <Typography variant="caption" sx={{ color: "#cbd5e1" }}>
              2° Struct: <b>{hoveredResidue.ss}</b>
            </Typography>
            <Typography variant="caption" sx={{ color: "#cbd5e1" }}>
              Hydrophobicity: <b>{hoveredResidue.hydrophobicity}</b>
            </Typography>
          </Stack>
        </Box>
      ) : (
        <Chip
          label="Drag to rotate · Scroll to zoom · Hover residue to inspect"
          size="small"
          sx={{
            position: "absolute",
            bottom: 14,
            left: 14,
            zIndex: 10,
            bgcolor: "rgba(15, 23, 42, 0.8)",
            backdropFilter: "blur(6px)",
            color: "#94a3b8",
            border: "1px solid rgba(148, 163, 184, 0.2)",
            fontSize: "0.75rem",
          }}
        />
      )}
    </Box>
  );
}