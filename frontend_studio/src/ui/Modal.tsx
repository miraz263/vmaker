import React, { useEffect } from "react";

export interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({ open, title, onClose, children, footer }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.65)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 80,
        padding: "16px",
      }}
    >
      <div
        className="vm-card"
        style={{
          width: "100%",
          maxWidth: "480px",
          boxShadow: "var(--vm-shadow-lg)",
          display: "flex",
          flexDirection: "column",
          gap: "14px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 700 }}>{title}</h2>
          <button type="button" className="vm-btn vm-btn--sm vm-btn--ghost" onClick={onClose} aria-label="Close dialog">
            ✕
          </button>
        </div>
        <div>{children}</div>
        {footer && <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>{footer}</div>}
      </div>
    </div>
  );
};
