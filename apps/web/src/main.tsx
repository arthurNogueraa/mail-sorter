import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./resilience";
import { applyTheme } from "./theme";

applyTheme();

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <ErrorBoundary fullPage>
      <App />
    </ErrorBoundary>,
  );
