import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter } from "react-router";
import App from "./App.tsx";
import "./index.css";
import { routes } from "./router.tsx";

if (import.meta.env.MODE === "mock") await import("./mocks/browser.ts");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App router={createBrowserRouter(routes)} />
  </StrictMode>,
);
