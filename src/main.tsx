import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ReminderApp } from "./ReminderApp";
import { resolveWindowSurface } from "./lib/windowSurface";
import "@fontsource-variable/inter";
import "./styles.css";

async function render() {
  const windowSurface = await resolveWindowSurface();

  createRoot(document.getElementById("root")!).render(
    <StrictMode>{windowSurface === "reminder" ? <ReminderApp /> : <App />}</StrictMode>,
  );
}

void render();
