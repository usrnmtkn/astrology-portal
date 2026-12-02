import { Suspense, type ReactNode } from "react";
import { ModalPortal } from "./ModalPortal";
import { PageLoading } from "./PageLoading";

function AuthDialogLoading() {
  return <>
    <h1 id="auth-flow-title" className="sr-only">Account</h1>
    <PageLoading message="Loading sign-in…" />
  </>;
}

export function PortalAuthDialog({ children, onClose }: { children?: ReactNode; onClose: () => void }) {
  return <ModalPortal onClose={onClose} closeOnBackdrop titleId="auth-flow-title"
    className="auth-flow-modal" panelClassName="auth-dialog">
    <Suspense fallback={<AuthDialogLoading />}>{children ?? <AuthDialogLoading />}</Suspense>
  </ModalPortal>;
}
