import React from "react";
import { createRoot } from "react-dom/client";
import { SnackbarProvider } from "./components/Snackbar.jsx";
import App from "./App.jsx";
import "./styles.css";
import { registerPwa } from './pwa.js';

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <SnackbarProvider><App /></SnackbarProvider>
  </React.StrictMode>,
);

if (import.meta.env.PROD) registerPwa();
