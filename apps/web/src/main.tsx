import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AuthProvider } from "./lib/auth";
import { BranchProvider } from "./lib/branch";
import { ThemeProvider } from "./lib/theme";
import { ThemedToaster } from "./components/ThemedToaster";
import App from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <AuthProvider>
        <BranchProvider>
          <ThemedToaster />
          <App />
        </BranchProvider>
      </AuthProvider>
    </ThemeProvider>
  </StrictMode>,
);
