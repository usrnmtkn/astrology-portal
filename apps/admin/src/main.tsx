import React, { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "./studio-system.css";
import { GeneratedContentAdminDashboard } from "./GeneratedContentAdminDashboard";
import { setupAdminReaderLinkTargets } from "./adminReaderLinks";
import { PageLoadBoundary } from "../../../src/shared/components/PageLoading";
import { AdminPageError, AdminPageLoading } from "./AdminPageError";

const ContentCoverageDashboard = lazy(() => import("./ContentCoverageDashboard"));
const MemoryGraphDashboard = lazy(() => import("./MemoryGraphDashboard"));
const AskTldrStudio = lazy(() => import("./AskTldrStudio"));

const pathname = window.location.pathname.replace(/\/$/u, "");
const Page = pathname === "/admin/content/ask-tldr" ? AskTldrStudio
  : pathname === "/admin/content/memory" ? MemoryGraphDashboard
  : pathname === "/admin/content/coverage" ? ContentCoverageDashboard
  : null;
const loadingLabel = Page === AskTldrStudio ? "Loading Ask TLDR…"
  : Page === MemoryGraphDashboard ? "Loading memory graph…" : "Loading content coverage…";
const root = document.getElementById("root")!;
const recoveryHref = Page ? "/admin/content#review-queue" : "#review-queue";

createRoot(root).render(
  <React.StrictMode>
    <PageLoadBoundary localAssetRecovery recoveryHref={recoveryHref} recoveryLabel="Open Review Queue"
      renderFallback={(detail, retry) => <AdminPageError detail={detail} onRetry={retry} recoveryHref={recoveryHref} />}>
    {Page ? (
      <Suspense fallback={<AdminPageLoading label={loadingLabel} />}><Page /></Suspense>
    ) : <GeneratedContentAdminDashboard />}
    </PageLoadBoundary>
  </React.StrictMode>
);

setupAdminReaderLinkTargets(root);
