import React, { useState, useEffect } from "react";
import {
  ThemeProvider, createTheme, CssBaseline, AppBar, Toolbar, Typography, Container,
  Box, Paper, Button, TextField, Tabs, Tab, Card, CardContent, Chip, Table,
  TableBody, TableCell, TableHead, TableRow, Select, MenuItem, FormControl,
  InputLabel, LinearProgress, Alert, Stack, Divider, InputAdornment, IconButton
} from "@mui/material";
import ScienceIcon from "@mui/icons-material/Science";
import DownloadIcon from "@mui/icons-material/Download";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdf";
import CompareArrowsIcon from "@mui/icons-material/CompareArrows";
import AdminPanelSettingsIcon from "@mui/icons-material/AdminPanelSettings";
import AddIcon from "@mui/icons-material/Add";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import SearchIcon from "@mui/icons-material/Search";
import FolderOutlinedIcon from "@mui/icons-material/FolderOutlined";
import LogoutIcon from "@mui/icons-material/Logout";
import ClearIcon from "@mui/icons-material/Clear";
import DeleteOutlineIcon from "@mui/icons-material/Clear";
import { authAPI, projectAPI, predictionAPI } from "./services/api";
import ProteinViewer3D from "./components/ProteinViewer3D";

const theme = createTheme({
  palette: {
    primary: { main: "#0284c7" },
    secondary: { main: "#6366f1" },
    background: { default: "#f8fafc", paper: "#ffffff" },
    text: { primary: "#0f172a", secondary: "#475569" },
  },
  typography: {
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    h5: { fontWeight: 700, fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
    h6: { fontWeight: 700, fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
    subtitle1: { fontWeight: 700, fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
    body1: { fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
    body2: { fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
    button: { textTransform: "none", fontWeight: 600, fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
  },
  shape: { borderRadius: 10 },
  components: {
    MuiButtonBase: {
      styleOverrides: {
        root: {
          "&:focus-visible": {
            outline: "2px solid #0284c7",
            outlineOffset: "2px",
          },
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          padding: "7px 16px",
          boxShadow: "none",
          "&:hover": { boxShadow: "0 2px 8px rgba(2, 132, 199, 0.18)" },
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04), 0 1px 2px rgba(15, 23, 42, 0.02)",
          border: "1px solid #e2e8f0",
        },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: { textTransform: "none", fontWeight: 600, fontSize: "0.9rem", minHeight: 48 },
      },
    },
  },
});

const SAMPLE_FASTA = `>Insulin_B_Chain_WildType\nFVNQHLCGSHLVEALYLVCGERGFFYTPKT`;

export default function App() {
  const [user, setUser] = useState(null);
  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState({ email: "", password: "", full_name: "", role: "researcher" });
  const [error, setError] = useState("");

  const [projects, setProjects] = useState([]);
  const [selectedProject, setSelectedProject] = useState(null);
  const [newProject, setNewProject] = useState({ name: "", description: "" });
  const [searchQuery, setSearchQuery] = useState("");

  const [sequenceText, setSequenceText] = useState(SAMPLE_FASTA);
  const [uploadFile, setUploadFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const [activePred, setActivePred] = useState(null);
  const [comparePred, setComparePred] = useState(null);
  const [mutationComparison, setMutationComparison] = useState(null);
  const [mainTab, setMainTab] = useState(0);
  const [detailTab, setDetailTab] = useState(0);
  const [adminStats, setAdminStats] = useState(null);

  useEffect(() => {
    if (localStorage.getItem("token")) {
      authAPI.me().then((res) => {
        setUser(res.data);
        loadProjects();
      }).catch(() => localStorage.removeItem("token"));
    }
  }, []);

  useEffect(() => {
    if (mainTab === 1 && activePred && comparePred && activePred.id !== comparePred.id) {
      predictionAPI
        .compareVariants(activePred.id, comparePred.id)
        .then((res) => setMutationComparison(res.data))
        .catch(() => setMutationComparison(null));
    } else {
      setMutationComparison(null);
    }
  }, [mainTab, activePred?.id, comparePred?.id]);

  const loadProjects = async () => {
    const res = await projectAPI.list();
    setProjects(res.data);
    if (res.data.length > 0 && !selectedProject) {
      selectProject(res.data[0].id);
    }
  };

  const selectProject = async (id, search = "") => {
    const res = await projectAPI.get(id, search);
    setSelectedProject(res.data);
    const preds = res.data.predictions || [];
    if (preds.length > 0) {
      const wt = preds.find((p) => /wild|wt/i.test(p.protein_name)) || preds[0];
      const latest = preds[preds.length - 1];
      const mut = latest.id !== wt.id ? latest : preds.find((p) => p.id !== wt.id) || null;
      setActivePred(wt);
      setComparePred(mut);
    } else {
      setActivePred(null);
      setComparePred(null);
    }
  };

  const handleAuth = async (e) => {
    e.preventDefault();
    setError("");
    try {
      if (authMode === "register") {
        await authAPI.register(authForm);
      }
      const loginRes = await authAPI.login(authForm.email, authForm.password);
      localStorage.setItem("token", loginRes.data.access_token);
      setUser(loginRes.data.user);
      loadProjects();
    } catch (err) {
      setError(err.response?.data?.detail || "Authentication failed");
    }
  };

  const handleCreateProject = async () => {
    if (!newProject.name.trim()) return;
    const res = await projectAPI.create(newProject);
    setNewProject({ name: "", description: "" });
    await loadProjects();
    selectProject(res.data.id);
  };

  const handleDeleteProject = async (proj) => {
    if (!window.confirm(`Delete project "${proj.name}" and all its predictions?`)) return;
    await projectAPI.remove(proj.id);
    const remaining = projects.filter((p) => p.id !== proj.id);
    setProjects(remaining);
    if (selectedProject?.id === proj.id) {
      setSelectedProject(null);
      setActivePred(null);
      setComparePred(null);
      if (remaining.length > 0) selectProject(remaining[0].id);
    }
  };

  const handleDeletePrediction = async (pred) => {
    if (!window.confirm(`Delete prediction "${pred.protein_name}"?`)) return;
    await predictionAPI.remove(pred.id);
    if (selectedProject) {
      await selectProject(selectedProject.id, searchQuery);
    }
  };

  const handleRunPrediction = async () => {
    if (!selectedProject) return;
    setSubmitting(true);
    setError("");
    try {
      const formData = new FormData();
      if (uploadFile) formData.append("file", uploadFile);
      else formData.append("sequence_text", sequenceText);

      const res = await predictionAPI.submit(selectedProject.id, formData);
      const latest = res.data.predictions[0];
      setActivePred(latest);
      setUploadFile(null);

      const interval = setInterval(async () => {
        const check = await predictionAPI.get(latest.id);
        setActivePred(check.data);
        if (check.data.status === "completed" || check.data.status === "failed") {
          clearInterval(interval);
          const projRes = await projectAPI.get(selectedProject.id, searchQuery);
          setSelectedProject(projRes.data);
        }
      }, 2000);
    } catch (err) {
      setError(err.response?.data?.detail || "Prediction submission failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownload = async (type) => {
    if (!activePred) return;
    const res = type === "pdf" ? await predictionAPI.exportPdf(activePred.id) : await predictionAPI.exportPdb(activePred.id);
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `${activePred.protein_name}_${type === "pdf" ? "report.pdf" : "annotated.pdb"}`);
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const loadAdminAnalytics = async () => {
    const res = await predictionAPI.adminAnalytics();
    setAdminStats(res.data);
  };

  if (!user) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Box component="main" sx={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", bgcolor: "#f1f5f9", p: 2 }}>
          <Paper sx={{ p: 4, width: "100%", maxWidth: 420, borderRadius: 3 }}>
            <Stack direction="row" spacing={1.2} alignItems="center" justifyContent="center" mb={1}>
              <Box sx={{ bgcolor: "#e0f2fe", p: 1, borderRadius: 2, display: "flex" }}>
                <ScienceIcon color="primary" fontSize="medium" aria-hidden="true" />
              </Box>
              <Typography variant="h5">ProteinSight AI</Typography>
            </Stack>
            <Typography variant="body2" color="text.secondary" align="center" mb={3}>
              Computational Structural Biology & Property Estimation
            </Typography>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            <form onSubmit={handleAuth} aria-label="Authentication form">
              {authMode === "register" && (
                <>
                  <TextField fullWidth size="small" label="Full Name" margin="normal" required value={authForm.full_name} onChange={(e) => setAuthForm({ ...authForm, full_name: e.target.value })} />
                  <FormControl fullWidth size="small" margin="normal">
                    <InputLabel id="role-select-label">Role</InputLabel>
                    <Select labelId="role-select-label" value={authForm.role} label="Role" onChange={(e) => setAuthForm({ ...authForm, role: e.target.value })}>
                      <MenuItem value="researcher">Researcher</MenuItem>
                      <MenuItem value="admin">Admin</MenuItem>
                    </Select>
                  </FormControl>
                </>
              )}
              <TextField fullWidth size="small" label="Email Address" type="email" margin="normal" required value={authForm.email} onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} />
              <TextField fullWidth size="small" label="Password" type="password" margin="normal" required value={authForm.password} onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} />
              <Button fullWidth type="submit" variant="contained" size="large" sx={{ mt: 2.5, py: 1.2 }}>
                {authMode === "login" ? "Sign In" : "Create Account"}
              </Button>
            </form>
            <Button fullWidth color="inherit" sx={{ mt: 1.5, color: "text.secondary" }} onClick={() => setAuthMode(authMode === "login" ? "register" : "login")}>
              {authMode === "login" ? "Don't have an account? Register" : "Already have an account? Sign In"}
            </Button>
          </Paper>
        </Box>
      </ThemeProvider>
    );
  }

  const resJson = activePred?.results_json || {};
  const bio = resJson.biophysical_metrics || {};
  const ss = resJson.secondary_structure || {};
  const func = resJson.function_classification || {};
  const predictions = selectedProject?.predictions || [];
  const optionsB = predictions.filter((p) => p.id !== activePred?.id);
  const isSameVariant = activePred && comparePred && activePred.id === comparePred.id;

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box sx={{ minHeight: "100vh", bgcolor: "#f8fafc" }}>
        <AppBar position="sticky" elevation={0} sx={{ bgcolor: "#0f172a", borderBottom: "1px solid #1e293b" }}>
          <Toolbar sx={{ gap: 2, minHeight: "64px !important" }}>
            <Stack direction="row" spacing={1.2} alignItems="center" sx={{ flexGrow: 1 }}>
              <Box sx={{ bgcolor: "rgba(56, 189, 248, 0.15)", p: 0.8, borderRadius: 1.5, display: "flex" }}>
                <ScienceIcon sx={{ color: "#38bdf8", fontSize: 22 }} aria-hidden="true" />
              </Box>
              <Typography variant="h6" sx={{ letterSpacing: "-0.02em", color: "#f8fafc" }}>
                ProteinSight AI
              </Typography>
            </Stack>

            <Tabs
              value={mainTab}
              aria-label="Primary workspace navigation"
              onChange={(_, v) => {
                setMainTab(v);
                if (v === 1 && predictions.length > 0) {
                  const wt = predictions.find((p) => /wild|wt/i.test(p.protein_name)) || predictions[0];
                  const mut = predictions.find((p) => p.id !== wt.id) || null;
                  setActivePred(wt);
                  setComparePred(mut);
                }
                if (v === 2) loadAdminAnalytics();
              }}
              textColor="inherit"
              TabIndicatorProps={{ sx: { bgcolor: "#38bdf8", height: 3, borderRadius: "3px 3px 0 0" } }}
            >
              <Tab label="Workspace" />
              <Tab icon={<CompareArrowsIcon fontSize="small" />} iconPosition="start" label="Variant Comparison" />
              {user.role === "admin" && <Tab icon={<AdminPanelSettingsIcon fontSize="small" />} iconPosition="start" label="Admin Analytics" />}
            </Tabs>

            <Stack direction="row" alignItems="center" sx={{ ml: 2, gap: 1.5 }}>
              <Chip
                label={`${user.full_name} · ${user.role === "admin" ? "Admin" : "Researcher"}`}
                size="small"
                sx={{
                  height: 32,
                  bgcolor: "#1e293b",
                  color: "#e2e8f0",
                  fontWeight: 500,
                  border: "1px solid #334155",
                  "& .MuiChip-label": { px: 1.5 },
                }}
              />
              <Button
                variant="outlined"
                size="small"
                aria-label="Sign out of account"
                startIcon={<LogoutIcon fontSize="small" />}
                onClick={() => { localStorage.removeItem("token"); setUser(null); }}
                sx={{
                  height: 32,
                  color: "#cbd5e1",
                  borderColor: "#334155",
                  "&:hover": { borderColor: "#64748b", bgcolor: "#1e293b" },
                }}
              >
                Logout
              </Button>
            </Stack>
          </Toolbar>
        </AppBar>

        <Container component="main" maxWidth="xl" sx={{ py: 3 }}>
          {mainTab === 2 && user.role === "admin" ? (
            <Paper sx={{ p: 3.5 }}>
              <Typography variant="h6" mb={0.5}>
                Platform Telemetry & Model Validation
              </Typography>
              <Typography variant="body2" color="text.secondary" mb={3}>
                Live workspace usage metrics and held-out model validation results.
              </Typography>

              {adminStats && (
                <>
                  <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", md: "repeat(4, 1fr)" }, gap: 2.5, mb: 4 }}>
                    <Card variant="outlined"><CardContent><Typography variant="body2" color="text.secondary">Total Researchers</Typography><Typography variant="h4" fontWeight={700} mt={0.5}>{adminStats.total_users}</Typography></CardContent></Card>
                    <Card variant="outlined"><CardContent><Typography variant="body2" color="text.secondary">Active Projects</Typography><Typography variant="h4" fontWeight={700} mt={0.5}>{adminStats.total_projects}</Typography></CardContent></Card>
                    <Card variant="outlined"><CardContent><Typography variant="body2" color="text.secondary">Total Predictions</Typography><Typography variant="h4" fontWeight={700} mt={0.5}>{adminStats.total_predictions}</Typography></CardContent></Card>
                    <Card variant="outlined"><CardContent><Typography variant="body2" color="text.secondary">Completed Jobs</Typography><Typography variant="h4" fontWeight={700} color="success.main" mt={0.5}>{adminStats.completed_predictions}</Typography></CardContent></Card>
                  </Box>

                  <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1.5}>
                    <Typography variant="subtitle1">Held-Out Model Validation Metrics</Typography>
                    <Chip label="solubility_metrics.json" size="small" variant="outlined" />
                  </Stack>
                  {!adminStats.benchmark_metrics || adminStats.benchmark_metrics.length === 0 ? (
                    <Alert severity="info">No benchmark metrics computed yet</Alert>
                  ) : (
                    <Table size="medium" aria-label="Held-out model validation metrics">
                      <TableHead sx={{ bgcolor: "#f8fafc" }}>
                        <TableRow>
                          <TableCell><b>Dataset</b></TableCell>
                          <TableCell><b>Embedding Model</b></TableCell>
                          <TableCell><b>Train / Test Split</b></TableCell>
                          <TableCell><b>Spearman ρ</b></TableCell>
                          <TableCell><b>Pearson r</b></TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {adminStats.benchmark_metrics.map((b, i) => (
                          <TableRow key={i} hover>
                            <TableCell sx={{ py: 1.5 }}>{b.dataset}</TableCell>
                            <TableCell sx={{ py: 1.5 }}><code>{b.embedding_model}</code></TableCell>
                            <TableCell sx={{ py: 1.5 }}>{b.n_train} / {b.n_test}</TableCell>
                            <TableCell sx={{ py: 1.5 }}>
                              <Chip label={b.spearman} color="primary" size="small" sx={{ fontWeight: 600 }} />
                            </TableCell>
                            <TableCell sx={{ py: 1.5 }}>
                              <Chip label={b.pearson} variant="outlined" size="small" sx={{ fontWeight: 600 }} />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </>
              )}
            </Paper>
          ) : mainTab === 1 ? (
            <Paper sx={{ p: 3.5 }}>
              <Box sx={{ mb: 3 }}>
                <Typography variant="h6" sx={{ mb: 0.75 }}>
                  Side-by-Side Variant & Mutation Impact Comparison
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Compare wild-type and mutated protein sequences across 3D folding, biophysical deltas, and ESM-2 masked-marginal log-likelihood.
                </Typography>
              </Box>

              {isSameVariant && (
                <Alert severity="warning" sx={{ mb: 3 }}>
                  Both slots have the same sequence selected. Choose two different variants to compare mutation impact.
                </Alert>
              )}

              {predictions.length < 2 && (
                <Alert
                  severity="info"
                  sx={{ mb: 3 }}
                  action={
                    <Button
                      size="small"
                      variant="outlined"
                      onClick={() => {
                        setSequenceText(`>Insulin_B_Chain_H10A_Mutant\nFVNQALCGSHLVEALYLVCGERGFFYTPKT`);
                        setMainTab(0);
                      }}
                    >
                      + Load Sample Mutant
                    </Button>
                  }
                >
                  Only one sequence exists in this project. Submit a mutated FASTA sequence in Workspace to compare side-by-side.
                </Alert>
              )}

              {mutationComparison && (
                <Card variant="outlined" sx={{ mb: 3, bgcolor: "#f8fafc" }}>
                  <CardContent sx={{ p: 2.5, "&:last-child": { pb: 2.5 } }}>
                    <Typography variant="subtitle2" fontWeight={700} mb={1}>
                      ESM-2 Masked-Marginal Mutation Impact (ΔLogLikelihood)
                    </Typography>
                    {!mutationComparison.compatible ? (
                      <Typography variant="body2" color="text.secondary">
                        {mutationComparison.reason}
                      </Typography>
                    ) : mutationComparison.mutations.length === 0 ? (
                      <Typography variant="body2" color="text.secondary">
                        Sequences are identical (0 substitutions detected).
                      </Typography>
                    ) : (
                      <Table size="small" aria-label="ESM-2 mutation log-likelihood deltas">
                        <TableHead>
                          <TableRow>
                            <TableCell><b>Mutation</b></TableCell>
                            <TableCell><b>Position</b></TableCell>
                            <TableCell><b>ESM-2 ΔLogLikelihood</b></TableCell>
                            <TableCell><b>Evolutionary Interpretation</b></TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {mutationComparison.mutations.map((m, idx) => (
                            <TableRow key={idx}>
                              <TableCell><b>{m.label}</b></TableCell>
                              <TableCell>{m.position}</TableCell>
                              <TableCell>
                                <Chip
                                  label={m.esm2_delta_logp}
                                  size="small"
                                  sx={{
                                    fontWeight: 700,
                                    bgcolor: m.esm2_delta_logp < -1.0 ? "#fee2e2" : "#dcfce7",
                                    color: m.esm2_delta_logp < -1.0 ? "#991b1b" : "#166534",
                                  }}
                                />
                              </TableCell>
                              <TableCell>{m.interpretation}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </CardContent>
                </Card>
              )}

              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, gap: 3.5, mt: 2 }}>
                {[
                  { id: "slot-a-select", label: "Variant A (Reference / Wild-Type)", pred: activePred, setter: setActivePred, list: predictions },
                  { id: "slot-b-select", label: "Variant B (Mutant / Homolog)", pred: comparePred, setter: setComparePred, list: optionsB },
                ].map((slot, idx) => {
                  const slotRes = slot.pred?.results_json || {};
                  const slotBio = slotRes.biophysical_metrics || {};
                  const slotSs = slotRes.secondary_structure || {};
                  const slotFunc = slotRes.function_classification || {};
                  return (
                    <Box key={idx}>
                      <FormControl fullWidth size="small" sx={{ mb: 2.5 }}>
                        <InputLabel id={`${slot.id}-label`} shrink>{slot.label}</InputLabel>
                        <Select
                          labelId={`${slot.id}-label`}
                          displayEmpty
                          value={slot.pred?.id || ""}
                          label={slot.label}
                          onChange={(e) => slot.setter(predictions.find((p) => p.id === e.target.value) || null)}
                        >
                          <MenuItem value="">
                            <em>Select a sequence...</em>
                          </MenuItem>
                          {slot.list.map((p) => (
                            <MenuItem key={p.id} value={p.id}>
                              {p.protein_name} ({p.sequence.length} aa)
                            </MenuItem>
                          ))}
                        </Select>
                      </FormControl>

                      {slot.pred ? (
                        <Box>
                          <ProteinViewer3D
                            predictionId={slot.pred.id}
                            residues={slotRes.residues}
                            structureSource={slotRes.structure_source || "esmfold"}
                            height={300}
                          />
                          <Table size="small" sx={{ mt: 2 }} aria-label={`${slot.label} biophysical summary`}>
                            <TableBody>
                              <TableRow>
                                <TableCell>Stability Score</TableCell>
                                <TableCell>
                                  <Box>
                                    <b>{slotBio.stability_score} / 100</b> ({slotBio.stability_label})
                                  </Box>
                                  {slotBio.instability_index != null && (
                                    <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.4 }}>
                                      Instability Index: {slotBio.instability_index}
                                    </Typography>
                                  )}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>Solubility Score</TableCell>
                                <TableCell>
                                  <Box>
                                    <b>{slotBio.solubility_score} / 100</b> ({slotBio.solubility_label})
                                  </Box>
                                  {slotBio.solubility_method && (
                                    <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.4 }}>
                                      Method: {slotBio.solubility_method}
                                    </Typography>
                                  )}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>Helix / Sheet / Coil</TableCell>
                                <TableCell>
                                  <Box>
                                    {slotSs.helix_percent}% / {slotSs.sheet_percent}% / {slotSs.coil_percent}%
                                  </Box>
                                  {slotSs.method && (
                                    <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.4 }}>
                                      Method: {slotSs.method}
                                    </Typography>
                                  )}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>Function Class</TableCell>
                                <TableCell>
                                  {slotFunc.confidence == null ? "Not determined" : slotFunc.predicted_enzyme_class}
                                </TableCell>
                              </TableRow>
                            </TableBody>
                          </Table>
                        </Box>
                      ) : (
                        <Box sx={{ p: 4, border: "1px dashed #cbd5e1", borderRadius: 2, textAlign: "center", color: "text.secondary" }}>
                          Select a variant from the dropdown above to inspect its 3D structure and biophysical deltas.
                        </Box>
                      )}
                    </Box>
                  );
                })}
              </Box>
            </Paper>
          ) : (
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "300px 1fr" }, gap: 2.5, alignItems: "start" }}>
              {/* Left Sidebar */}
              <Stack component="aside" aria-label="Projects and prediction history" spacing={2.5}>
                <Paper sx={{ p: 2.5 }}>
                  <Typography variant="subtitle1" sx={{ mb: 1.5 }}>
                    Research Projects
                  </Typography>
                  <Box sx={{ display: "flex", gap: 1, mb: 2 }}>
                    <TextField
                      size="small"
                      fullWidth
                      label="New project name"
                      value={newProject.name}
                      onChange={(e) => setNewProject({ ...newProject, name: e.target.value })}
                    />
                    <Button
                      variant="contained"
                      aria-label="Create project"
                      onClick={handleCreateProject}
                      sx={{ minWidth: 40, px: 1.5, flexShrink: 0 }}
                    >
                      <AddIcon fontSize="small" />
                    </Button>
                  </Box>

                  <Box sx={{ display: "flex", flexDirection: "column", gap: 1.2 }}>
                    {projects.map((p) => {
                      const isSelected = selectedProject?.id === p.id;
                      return (
                        <Box key={p.id} sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                          <Button
                            fullWidth
                            variant={isSelected ? "contained" : "text"}
                            startIcon={<FolderOutlinedIcon fontSize="small" />}
                            onClick={() => selectProject(p.id)}
                            sx={{
                              justifyContent: "flex-start",
                              textAlign: "left",
                              py: 1.1,
                              px: 1.5,
                              bgcolor: isSelected ? "#0284c7" : "#f8fafc",
                              color: isSelected ? "#fff" : "#334155",
                              border: isSelected ? "none" : "1px solid #e2e8f0",
                              "&:hover": { bgcolor: isSelected ? "#0369a1" : "#f1f5f9" },
                            }}
                          >
                            <Typography variant="body2" fontWeight={600} noWrap>
                              {p.name}
                            </Typography>
                          </Button>
                          <IconButton
                            size="small"
                            aria-label={`Delete project ${p.name}`}
                            onClick={() => handleDeleteProject(p)}
                            sx={{ color: "text.secondary", "&:hover": { color: "error.main" } }}
                          >
                            <DeleteOutlineIcon fontSize="small" />
                          </IconButton>
                        </Box>
                      );
                    })}
                  </Box>
                </Paper>

                {selectedProject && (
                  <Paper sx={{ p: 2.5 }}>
                    <Typography variant="subtitle1" mb={1.5}>
                      Prediction History
                    </Typography>
                    <TextField
                      size="small"
                      fullWidth
                      label="Search sequences"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        selectProject(selectedProject.id, e.target.value);
                      }}
                      InputProps={{
                        startAdornment: (
                          <InputAdornment position="start">
                            <SearchIcon fontSize="small" color="action" />
                          </InputAdornment>
                        ),
                      }}
                      sx={{ mb: 1.5 }}
                    />
                    <Stack spacing={1} sx={{ maxHeight: 380, overflowY: "auto" }}>
                      {predictions.map((pred) => {
                        const isActive = activePred?.id === pred.id;
                        return (
                          <Box
                            key={pred.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => setActivePred(pred)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setActivePred(pred);
                              }
                            }}
                            sx={{
                              p: 1.5,
                              borderRadius: 2,
                              cursor: "pointer",
                              border: isActive ? "1.5px solid #0284c7" : "1px solid #e2e8f0",
                              bgcolor: isActive ? "#f0f9ff" : "#ffffff",
                              transition: "all 0.15s ease",
                              "&:hover": { borderColor: "#38bdf8", bgcolor: "#f8fafc" },
                              "&:focus-visible": { outline: "2px solid #0284c7", outlineOffset: "2px" },
                            }}
                          >
                            <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={0.5}>
                              <Typography variant="body2" fontWeight={600} noWrap>
                                {pred.protein_name}
                              </Typography>
                              <IconButton
                                size="small"
                                aria-label={`Delete prediction ${pred.protein_name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeletePrediction(pred);
                                }}
                                sx={{ p: 0.3, color: "text.secondary", "&:hover": { color: "error.main" } }}
                              >
                                <DeleteOutlineIcon sx={{ fontSize: 16 }} />
                              </IconButton>
                            </Stack>
                            <Stack direction="row" justifyContent="space-between" alignItems="center" mt={0.8}>
                              <Typography variant="caption" color="text.secondary">
                                {pred.sequence.length} aa · {pred.input_type.toUpperCase()}
                              </Typography>
                              <Chip
                                label={pred.status}
                                size="small"
                                sx={{
                                  height: 20,
                                  fontSize: "0.7rem",
                                  fontWeight: 600,
                                  bgcolor: pred.status === "completed" ? "#dcfce7" : pred.status === "failed" ? "#fee2e2" : "#fef3c7",
                                  color: pred.status === "completed" ? "#166534" : pred.status === "failed" ? "#991b1b" : "#92400e",
                                }}
                              />
                            </Stack>
                          </Box>
                        );
                      })}
                    </Stack>
                  </Paper>
                )}
              </Stack>

              {/* Right Main Workspace */}
              <Stack spacing={2.5} sx={{ minWidth: 0 }}>
                <Paper sx={{ p: 2.5 }}>
                  <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 0.5 }}>
                    <Typography variant="subtitle1">
                      Sequence & Structure Input
                    </Typography>
                    {(sequenceText.trim() || uploadFile) && (
                      <Button
                        size="small"
                        color="inherit"
                        aria-label="Clear sequence and file input"
                        startIcon={<ClearIcon fontSize="small" />}
                        onClick={() => {
                          setSequenceText("");
                          setUploadFile(null);
                        }}
                        sx={{ color: "text.secondary" }}
                      >
                        Clear Input
                      </Button>
                    )}
                  </Box>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
                    Paste one or more FASTA sequences (5–400 aa), or upload a .FASTA / .PDB / .CIF file for 3D folding and property inference.
                  </Typography>
                  {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                  {!selectedProject && <Alert severity="info" sx={{ mb: 2 }}>Create or select a project on the left to begin.</Alert>}
                  <TextField
                    multiline
                    rows={3}
                    fullWidth
                    label="FASTA Sequence Input"
                    InputLabelProps={{ shrink: true }}
                    value={sequenceText}
                    onChange={(e) => setSequenceText(e.target.value)}
                    placeholder=">Protein_Target_Name&#10;FVNQHLCGSHLVEALYLVCGERGFFYTPKT"
                    InputProps={{ sx: { fontFamily: "ui-monospace, Consolas, monospace", fontSize: "0.88rem", bgcolor: "#f8fafc" } }}
                    sx={{ mb: 2 }}
                  />
                  <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" gap={1.5}>
                    <Button variant="outlined" component="label" startIcon={<UploadFileIcon />}>
                      {uploadFile ? uploadFile.name : "Upload FASTA / PDB"}
                      <input
                        type="file"
                        hidden
                        aria-label="Upload FASTA or PDB file"
                        accept=".fasta,.fa,.txt,.pdb,.cif"
                        onClick={(e) => {
                          e.target.value = null;
                        }}
                        onChange={(e) => {
                          if (e.target.files?.[0]) setUploadFile(e.target.files[0]);
                        }}
                      />
                    </Button>
                    {uploadFile && (
                      <Button
                        variant="outlined"
                        color="error"
                        size="small"
                        aria-label="Remove uploaded file"
                        startIcon={<ClearIcon fontSize="small" />}
                        onClick={() => setUploadFile(null)}
                      >
                        Remove File
                      </Button>
                    )}
                    <Button
                      variant="contained"
                      startIcon={<PlayArrowIcon />}
                      disabled={!selectedProject || submitting || (!sequenceText.trim() && !uploadFile)}
                      onClick={handleRunPrediction}
                    >
                      {submitting ? "Running AI Pipeline..." : "Run Structure & Property Prediction"}
                    </Button>
                  </Stack>
                </Paper>

                {activePred && (
                  <Paper sx={{ p: 2.5 }}>
                    <Box
                      sx={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        flexWrap: "wrap",
                        gap: 2,
                        mb: 2.5,
                      }}
                    >
                      <Box sx={{ flex: 1, minWidth: 240 }}>
                        <Typography variant="h6" sx={{ mb: 0.4 }}>
                          {activePred.protein_name}
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                          Model Backbone: <b>{resJson.model_used || "ESM-2 + ESMFold"}</b> · Sequence Length: <b>{activePred.sequence.length} residues</b>
                        </Typography>
                      </Box>

                      {activePred.status === "completed" && (
                        <Stack direction="row" spacing={1.5} flexWrap="wrap" gap={1}>
                          <Button variant="outlined" size="small" startIcon={<DownloadIcon />} onClick={() => handleDownload("pdb")}>
                            Export Annotated PDB
                          </Button>
                          <Button variant="contained" size="small" startIcon={<PictureAsPdfIcon />} onClick={() => handleDownload("pdf")}>
                            Download PDF Report
                          </Button>
                        </Stack>
                      )}
                    </Box>

                    {activePred.status === "failed" ? (
                      <Alert severity="error">
                        {resJson.error || "Prediction failed. Please check your sequence or structure file."}
                      </Alert>
                    ) : activePred.status !== "completed" ? (
                      <Box py={5} role="status" aria-live="polite">
                        <Typography align="center" color="text.secondary" mb={1.5}>
                          Running ESMFold 3D Folding & ESM-2 Property Inference...
                        </Typography>
                        <LinearProgress sx={{ maxWidth: 400, mx: "auto", borderRadius: 2 }} />
                      </Box>
                    ) : (
                      <>
                        {resJson.structure_source === "fallback" && (
                          <Alert severity="warning" sx={{ mb: 2.5 }}>
                            Approximate alpha-helical backbone — ESMFold API was unreachable, so 3D confidence and structure-derived SSE are disabled.
                          </Alert>
                        )}

                        {/* 3D Structure & Biophysical Summary Grid */}
                        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "1.15fr 1fr" }, gap: 2.5, mb: 3 }}>
                          <ProteinViewer3D
                            predictionId={activePred.id}
                            residues={resJson.residues}
                            structureSource={resJson.structure_source || "esmfold"}
                            height={360}
                          />

                          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 2, alignContent: "start", minWidth: 0 }}>
                            <Card variant="outlined" sx={{ bgcolor: "#f8fafc" }}>
                              <CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
                                <Typography variant="caption" fontWeight={600} color="text.secondary">
                                  STABILITY SCORE
                                </Typography>
                                <Typography variant="h4" fontWeight={700} color="primary.main" my={0.5}>
                                  {bio.stability_score}<Typography component="span" variant="body2" color="text.secondary">/100</Typography>
                                </Typography>
                                <Chip label={bio.stability_label} size="small" sx={{ bgcolor: "#dcfce7", color: "#166534", fontWeight: 600 }} />
                                {bio.stability_method && (
                                  <Typography variant="caption" display="block" color="text.secondary" mt={0.8}>
                                    {bio.stability_method} (II: {bio.instability_index})
                                  </Typography>
                                )}
                              </CardContent>
                            </Card>

                            <Card variant="outlined" sx={{ bgcolor: "#f8fafc" }}>
                              <CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
                                <Typography variant="caption" fontWeight={600} color="text.secondary">
                                  AQUEOUS SOLUBILITY
                                </Typography>
                                <Typography variant="h4" fontWeight={700} color="secondary.main" my={0.5}>
                                  {bio.solubility_score}<Typography component="span" variant="body2" color="text.secondary">/100</Typography>
                                </Typography>
                                <Chip
                                  label={bio.solubility_label}
                                  size="small"
                                  sx={{
                                    bgcolor: bio.solubility_score > 70 ? "#dcfce7" : "#fef3c7",
                                    color: bio.solubility_score > 70 ? "#166534" : "#92400e",
                                    fontWeight: 600,
                                  }}
                                />
                                {bio.solubility_method && (
                                  <Typography variant="caption" display="block" color="text.secondary" mt={0.8}>
                                    {bio.solubility_method}
                                  </Typography>
                                )}
                              </CardContent>
                            </Card>

                            <Card variant="outlined" sx={{ gridColumn: "1 / -1", bgcolor: "#f8fafc" }}>
                              <CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
                                <Typography variant="caption" fontWeight={600} color="text.secondary">
                                  SECONDARY STRUCTURE COMPOSITION
                                </Typography>
                                <Stack direction="row" flexWrap="wrap" gap={1} mt={1}>
                                  <Chip label={`Alpha-Helix: ${ss.helix_percent}%`} size="small" sx={{ bgcolor: "#fce7f3", color: "#9d174d", fontWeight: 600 }} />
                                  <Chip label={`Beta-Sheet: ${ss.sheet_percent}%`} size="small" sx={{ bgcolor: "#fef3c7", color: "#92400e", fontWeight: 600 }} />
                                  <Chip label={`Random Coil: ${ss.coil_percent}%`} size="small" sx={{ bgcolor: "#e2e8f0", color: "#334155", fontWeight: 600 }} />
                                </Stack>
                                {ss.method && (
                                  <Typography variant="caption" display="block" color="text.secondary" mt={1}>
                                    Method: {ss.method}
                                  </Typography>
                                )}
                              </CardContent>
                            </Card>

                            <Card variant="outlined" sx={{ gridColumn: "1 / -1", bgcolor: "#f8fafc", minWidth: 0 }}>
                              <CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
                                <Typography variant="caption" fontWeight={600} color="text.secondary">
                                  PREDICTED FUNCTION & CLASS
                                </Typography>
                                <Typography variant="body2" fontWeight={700} mt={0.5} mb={1}>
                                  {func.confidence == null ? "Not determined" : func.predicted_enzyme_class}
                                </Typography>
                                {func.confidence == null ? (
                                  <Typography variant="caption" color="text.secondary">
                                    {func.predicted_enzyme_class || "No confident homolog"}
                                  </Typography>
                                ) : (
                                  <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.8 }}>
                                    {(func.go_terms || []).map((g, i) => (
                                      <Chip
                                        key={i}
                                        label={g}
                                        size="small"
                                        variant="outlined"
                                        sx={{
                                          bgcolor: "#fff",
                                          maxWidth: "100%",
                                          height: "auto",
                                          "& .MuiChip-label": { whiteSpace: "normal", py: 0.4 },
                                        }}
                                      />
                                    ))}
                                  </Box>
                                )}
                              </CardContent>
                            </Card>
                          </Box>
                        </Box>

                        <Divider sx={{ my: 2.5 }} />

                        <Tabs
                          value={detailTab}
                          aria-label="Prediction detail sections"
                          onChange={(_, v) => setDetailTab(v)}
                          sx={{ mb: 2, borderBottom: "1px solid #e2e8f0" }}
                        >
                          <Tab label="Candidate Functional Residues" />
                          <Tab label="Domains & Motifs" />
                          <Tab label="Homolog Comparison" />
                          <Tab label="Evolutionary MSA" />
                        </Tabs>

                        {detailTab === 0 && (
                          <Table size="small" aria-label="Candidate functional residues">
                            <TableHead sx={{ bgcolor: "#f8fafc" }}>
                              <TableRow>
                                <TableCell><b>Residue #</b></TableCell>
                                <TableCell><b>Amino Acid</b></TableCell>
                                <TableCell><b>Candidate Role (Heuristic)</b></TableCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              {(resJson.binding_sites || []).length === 0 ? (
                                <TableRow>
                                  <TableCell colSpan={3}>No adjacent catalytic-motif candidate pairs detected.</TableCell>
                                </TableRow>
                              ) : (
                                resJson.binding_sites.map((s, i) => (
                                  <TableRow key={i} hover>
                                    <TableCell>{s.residue_index}</TableCell>
                                    <TableCell><Chip label={s.amino_acid} size="small" sx={{ fontWeight: 700 }} /></TableCell>
                                    <TableCell>{s.site_type}</TableCell>
                                  </TableRow>
                                ))
                              )}
                            </TableBody>
                          </Table>
                        )}

                        {detailTab === 1 && (
                          <Table size="small" aria-label="Detected PROSITE domains and motifs">
                            <TableHead sx={{ bgcolor: "#f8fafc" }}>
                              <TableRow>
                                <TableCell><b>Motif / Domain</b></TableCell>
                                <TableCell><b>Position</b></TableCell>
                                <TableCell><b>Matched Pattern</b></TableCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              {(resJson.detected_motifs || []).length === 0 ? (
                                <TableRow><TableCell colSpan={3}>No canonical PROSITE motifs matched in short sequence.</TableCell></TableRow>
                              ) : (
                                resJson.detected_motifs.map((m, i) => (
                                  <TableRow key={i} hover>
                                    <TableCell>{m.motif_name}</TableCell>
                                    <TableCell>{m.start} – {m.end}</TableCell>
                                    <TableCell><code>{m.matched_sequence}</code></TableCell>
                                  </TableRow>
                                ))
                              )}
                            </TableBody>
                          </Table>
                        )}

                        {detailTab === 2 && (
                          <>
                            <Alert severity="info" sx={{ mb: 1.5 }}>
                              External database search and 3D structural alignment (RMSD / TM-score) are not implemented in this version. Showing global BLOSUM62 sequence identity against the 6 built-in Swiss-Prot references.
                            </Alert>
                            {(resJson.homologs || []).length === 0 ? (
                              <Typography variant="body2" color="text.secondary">
                                No reference alignment rows computed for this record.
                              </Typography>
                            ) : (
                              <Table size="small" aria-label="Sequence identity vs 6 references">
                                <TableHead sx={{ bgcolor: "#f8fafc" }}>
                                  <TableRow>
                                    <TableCell><b>UniProt Accession</b></TableCell>
                                    <TableCell><b>Reference Entry</b></TableCell>
                                    <TableCell><b>Annotated Class</b></TableCell>
                                    <TableCell><b>Sequence Identity (Global Alignment vs 6 References)</b></TableCell>
                                  </TableRow>
                                </TableHead>
                                <TableBody>
                                  {resJson.homologs.map((h, i) => (
                                    <TableRow key={i} hover>
                                      <TableCell><b>{h.accession || h.pdb_id}</b></TableCell>
                                      <TableCell>{h.entry || h.name}</TableCell>
                                      <TableCell>{h.function_class || "—"}</TableCell>
                                      <TableCell>{h.sequence_identity}</TableCell>
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                            )}
                          </>
                        )}

                        {detailTab === 3 && (
                          (activePred.msa_data || "").match(/^>/gm)?.length >= 2 ? (
                            <Box
                              component="pre"
                              sx={{
                                bgcolor: "#0f172a",
                                color: "#38bdf8",
                                p: 2.5,
                                borderRadius: 2,
                                overflowX: "auto",
                                fontSize: "0.82rem",
                                lineHeight: 1.6,
                              }}
                            >
                              {activePred.msa_data}
                            </Box>
                          ) : (
                            <Alert severity="info">
                              Evolutionary Multiple Sequence Alignment (MMseqs2 / Clustal) is not implemented in this version.
                            </Alert>
                          )
                        )}
                      </>
                    )}
                  </Paper>
                )}
              </Stack>
            </Box>
          )}
        </Container>
      </Box>
    </ThemeProvider>
  );
}