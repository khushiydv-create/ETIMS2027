/**
 * Keep-alive pinger for ETIMS 2027 on Render.
 * Usage:
 *   node ping-render.js https://your-app.onrender.com
 *   node ping-render.js https://your-app.onrender.com --no-open
 *   node ping-render.js https://your-app.onrender.com --once
 */

const { execFile } = require("child_process");

const INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const REQUEST_TIMEOUT_MS = 20_000;

function parseArgs(argv) {
  const args = argv.slice(2);
  let rawUrl = process.env.RENDER_URL || "https://etims2027-m8v0.onrender.com";
  let openBrowser = true;
  let runOnce = false;

  for (const arg of args) {
    if (arg === "--no-open") {
      openBrowser = false;
    } else if (arg === "--once") {
      runOnce = true;
    } else if (!arg.startsWith("-")) {
      rawUrl = arg;
    }
  }

  return { rawUrl: rawUrl.trim(), openBrowser, runOnce };
}

function buildUrls(rawUrl) {
  const parsed = new URL(rawUrl);
  const siteUrl = parsed.origin + (parsed.pathname === "/" ? "" : parsed.pathname);
  const pingUrl =
    parsed.pathname && parsed.pathname !== "/"
      ? parsed.toString()
      : `${parsed.origin}/api/health`;
  return { siteUrl, pingUrl };
}

function openInDefaultBrowser(url) {
  if (process.platform === "win32") {
    execFile("cmd", ["/c", "start", "", url], (err) => {
      if (err) console.error("Could not open browser:", err.message);
    });
    return;
  }
  const cmd = process.platform === "darwin" ? "open" : "xdg-open";
  execFile(cmd, [url], (err) => {
    if (err) console.error("Could not open browser:", err.message);
  });
}

async function ping(pingUrl) {
  const startedAt = Date.now();
  const timestamp = new Date().toLocaleTimeString();

  try {
    const res = await fetch(pingUrl, {
      method: "GET",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    const elapsedMs = Date.now() - startedAt;
    console.log(`[${timestamp}] GET ${pingUrl} -> ${res.status} (${elapsedMs} ms)`);
  } catch (err) {
    const elapsedMs = Date.now() - startedAt;
    console.error(`[${timestamp}] Ping failed (${elapsedMs} ms): ${err.message}`);
  }
}

async function main() {
  const { rawUrl, openBrowser, runOnce } = parseArgs(process.argv);

  if (!rawUrl) {
    console.error("Usage: node ping-render.js <YOUR_RENDER_URL> [--no-open] [--once]");
    console.error("Example: node ping-render.js https://etims-2027.onrender.com");
    process.exit(1);
  }

  let urls;
  try {
    urls = buildUrls(rawUrl);
  } catch {
    console.error(`Invalid URL: "${rawUrl}". Include https:// (e.g. https://etims-2027.onrender.com).`);
    process.exit(1);
  }

  console.log(`Target site : ${urls.siteUrl}`);
  console.log(`Ping route  : ${urls.pingUrl}`);
  console.log(`Interval    : every 10 minutes`);

  await ping(urls.pingUrl);

  if (openBrowser) {
    console.log(`Opening ${urls.siteUrl} in your default browser...`);
    openInDefaultBrowser(urls.siteUrl);
  }

  if (runOnce) return;

  setInterval(() => {
    ping(urls.pingUrl);
  }, INTERVAL_MS);
}

main();
