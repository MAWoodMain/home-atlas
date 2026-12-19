import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HOME_ATLAS_VERSION } from "@home-atlas/shared";
import { App } from "./App.js";
import "./styles.css";

export const WEB_APP_VERSION = HOME_ATLAS_VERSION;

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
