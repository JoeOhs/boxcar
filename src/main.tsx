import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { migrateLegacyKeys } from "./lib/keyVault";
import { recoverUnsavedDrafts } from "./lib/draftRecovery";
import { AppProvider } from "./state/AppState";
import { researchIdFromHash } from "./lib/researchWindow";

const ResearchWindow = lazy(() => import("./components/ResearchWindow"));

// Keys an earlier version saved as plain text are encrypted before anything reads them.
void migrateLegacyKeys();

// A research item's own window (opened from the Research panel) shows only that item.
const researchId = researchIdFromHash(window.location.hash);

if (researchId) {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Suspense fallback={null}>
        <ResearchWindow id={researchId} />
      </Suspense>
    </StrictMode>,
  );
} else {
  // Typing saved only as a safety copy (the window closed mid-save) goes back into the
  // database before the Write screen reads it. A failure here never stops the app opening.
  // Only the main window does this: a research window must not touch the chapters.
  recoverUnsavedDrafts()
    .catch(() => 0)
    .finally(() => {
      createRoot(document.getElementById("root")!).render(
        <StrictMode>
          <AppProvider>
            <App />
          </AppProvider>
        </StrictMode>,
      );
    });
}

// Keeps the app available with no connection once it has been opened once.
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      // Offline caching is a bonus; the app works without it.
    });
  });
}
