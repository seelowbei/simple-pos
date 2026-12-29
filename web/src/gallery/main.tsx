import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import "../index.css";
import { Gallery } from "./Gallery.tsx";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MemoryRouter initialEntries={["/pos"]}>
      <Gallery />
    </MemoryRouter>
  </StrictMode>,
);
