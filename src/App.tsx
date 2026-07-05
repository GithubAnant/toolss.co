import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Analytics } from "@vercel/analytics/react";
import { Databuddy } from "@databuddy/sdk/react";
import "./components/BottomSheet.css";
import { ToastProvider } from "./contexts/ToastContext";

// Page imports
import { HomePage } from "./pages/HomePage";
import { AdminPage } from "./pages/AdminPage";
import { SubmitPage } from "./pages/SubmitPage";

function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Databuddy clientId="rzgzxIRFjLiP5-y4HNrlo" enableBatching={true} />
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/submit" element={<SubmitPage />} />
          <Route path="/admin" element={<AdminPage />} />
          {/* Catch all unknown routes and redirect to home */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <Analytics />
      </BrowserRouter>
    </ToastProvider>
  );
}

export default App;
