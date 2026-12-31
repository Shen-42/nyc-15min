import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./oldBrowsers";
import "@fontsource/atkinson-hyperlegible/400.css";
import "@fontsource/atkinson-hyperlegible/700.css";
// Before the site's own styles, which adjust it. The map's code comes later (App.jsx).
import "maplibre-gl/dist/maplibre-gl.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/layout.css";
import "./styles/controls.css";
import "./styles/panel.css";
import "./styles/map.css";
import "./styles/forced-colors.css";
import App from "./App.jsx";
import ErrorBoundary from "./components/ErrorBoundary";
import { allowTranslation } from "./translated";

const root = document.getElementById("root");
allowTranslation(root);
createRoot(root).render(
  <StrictMode>
    {/* A last safety net: a crash anywhere shows a message, not a blank page. */}
    <ErrorBoundary name="app" className="crash--page">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
