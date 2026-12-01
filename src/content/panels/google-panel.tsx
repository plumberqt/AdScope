import { createRoot } from "react-dom/client";
import { AdLibraryDrawer } from "./AdLibraryDrawer.tsx";

function mountGooglePanel() {
  if (document.getElementById("adscope-root")) return;
  const host = document.createElement("div");
  host.id = "adscope-root";
  const sr = host.attachShadow({ mode: "open" });
  const mountPoint = document.createElement("div");
  sr.appendChild(mountPoint);
  (document.body || document.documentElement).appendChild(host);
  createRoot(mountPoint).render(<AdLibraryDrawer source="google" />);
}

mountGooglePanel();
