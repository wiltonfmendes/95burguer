import { api, stored, save, $ } from "./shared.js";

// One random ID per tab and 30-minute period of activity. Never use contact data.
const key = "95.visit";
const idle = 30 * 60000;
let last = 0,
  session = null;
const privateMode =
  navigator.globalPrivacyControl || navigator.doNotTrack === "1";
let allowed = !privateMode && stored("measure", true);
let browsing = false;
function note() {
  if (!allowed || !browsing || document.hidden) return;
  const now = Date.now();
  if (now - last < 60000) return;
  try {
    if (!session) session = JSON.parse(sessionStorage.getItem(key));
    if (!session || now - session.at >= idle)
      session = { id: crypto.randomUUID() };
    session.at = now;
    sessionStorage.setItem(key, JSON.stringify(session));
    last = now;
    api("/visits", "POST", { id: session.id }).catch(() => {});
  } catch {
    session = null;
  }
}
export function visitId() {
  note();
  return allowed ? session?.id : undefined;
}
export function setupVisits(tracking) {
  const enabled = $("measureVisits");
  enabled.checked = allowed;
  enabled.disabled = !!privateMode;
  window.addEventListener("storage", (event) => {
    if (event.key !== "95.measure") return;
    allowed = !privateMode && stored("measure", true);
    enabled.checked = allowed;
    session = null;
    last = 0;
    try {
      sessionStorage.removeItem(key);
    } catch {}
    note();
  });
  enabled.onchange = () => {
    allowed = enabled.checked;
    try {
      save("measure", allowed);
      sessionStorage.removeItem(key);
    } catch {}
    session = null;
    last = 0;
    note();
  };
  browsing = !tracking;
  const activity = () => {
    if (!browsing && !$("modal").open) browsing = true;
    note();
  };
  for (const event of ["pointerdown", "keydown", "scroll"])
    window.addEventListener(event, activity, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (!last) note();
  });
  note();
}
