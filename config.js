// Set BACKEND_URL to your deployed Render backend URL (no trailing slash) before deploying to Vercel.
// Example: "https://etims-2027-api.onrender.com"
window.ETIMS_CONFIG = {
  BACKEND_URL: "https://YOUR-RENDER-APP.onrender.com"
};

window.getEtimsApiBase = function () {
  const configured = String(window.ETIMS_CONFIG && window.ETIMS_CONFIG.BACKEND_URL || "")
    .trim()
    .replace(/\/+$/, "");

  const isLocal =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1" ||
    window.location.protocol === "file:";

  if (isLocal) {
    return window.location.origin.startsWith("http")
      ? window.location.origin
      : "http://localhost:5000";
  }

  if (configured && !configured.includes("YOUR-RENDER-APP")) {
    return configured;
  }

  return window.location.origin;
};
