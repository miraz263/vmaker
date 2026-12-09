import React from "react";

export interface EmptyStateProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ title, description, action }) => (
  <div className="vm-empty">
    <div style={{ fontWeight: 600, color: "var(--vm-text)", marginBottom: description ? "4px" : "0" }}>{title}</div>
    {description && <div style={{ marginBottom: action ? "12px" : "0" }}>{description}</div>}
    {action}
  </div>
);

export const Skeleton: React.FC<{ width?: string; height?: string }> = ({ width = "100%", height = "14px" }) => (
  <div
    aria-hidden="true"
    style={{
      width,
      height,
      borderRadius: "var(--vm-radius-sm)",
      background: "var(--vm-panel-hover)",
      opacity: 0.7,
    }}
  />
);
