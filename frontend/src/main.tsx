import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "./styles/theme.css";
import { App } from "./App";
import { resolveTheme } from "./theme";

document.documentElement.dataset.theme = resolveTheme();

const root = document.getElementById("root");
if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
