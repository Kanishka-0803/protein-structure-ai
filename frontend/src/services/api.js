import axios from "axios";

const API_BASE = import.meta.env.VITE_API_BASE || "http://127.0.0.1:8000";

const api = axios.create({
  baseURL: API_BASE,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export const authAPI = {
  register: (data) => api.post("/api/auth/register", data),
  login: (email, password) => {
    const formData = new URLSearchParams();
    formData.append("username", email);
    formData.append("password", password);
    return api.post("/api/auth/login", formData);
  },
  me: () => api.get("/api/auth/me"),
};

export const projectAPI = {
  list: () => api.get("/api/projects/"),
  create: (data) => api.post("/api/projects/", data),
  get: (id, search = "", status = "") =>
    api.get(`/api/projects/${id}`, { params: { search: search || undefined, status: status || undefined } }),
  remove: (id) => api.delete(`/api/projects/${id}`),
};

export const predictionAPI = {
  submit: (projectId, formData) =>
    api.post(`/api/predictions/submit/${projectId}`, formData, {
      headers: { "Content-Type": "multipart/form-data" },
    }),
  get: (id) => api.get(`/api/predictions/${id}`),
  remove: (id) => api.delete(`/api/predictions/${id}`),
  compareVariants: (predAId, predBId) => api.get(`/api/predictions/compare/${predAId}/${predBId}`),
  exportPdf: (id) => api.get(`/api/predictions/${id}/export/pdf`, { responseType: "blob" }),
  exportPdb: (id) => api.get(`/api/predictions/${id}/export/pdb`, { responseType: "blob" }),
  adminAnalytics: () => api.get("/api/predictions/admin/analytics"),
};

export { API_BASE };
export default api;