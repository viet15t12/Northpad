import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { markMainModuleReady } from "@/lib/startupProfile";
import "./index.css";

markMainModuleReady();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

