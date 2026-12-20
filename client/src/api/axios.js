import axios from "axios";

const base = "";
const api = axios.create({ baseURL: base, withCredentials: true });

let refreshPromise = null;

function okay(success) {
  return success;
}

async function notokay(failure) {
  const originalRequest = failure.config;
  if (
    failure.response?.data?.error === "expired" &&
    originalRequest &&
    !originalRequest._retry
  ) {
    originalRequest._retry = true;
    try {
      if (!refreshPromise) {
        refreshPromise = api.post("/api/auth/refresh").finally(() => {
          refreshPromise = null;
        });
      }
      await refreshPromise;
      return api(originalRequest);
    } catch (errrefresh) {
      return Promise.reject(errrefresh);
    }
  }
  return Promise.reject(failure);
}

api.interceptors.response.use(okay, notokay);
export default api;
