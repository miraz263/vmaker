import React from "react";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  title?: string;
  actions?: React.ReactNode;
}

export const Card: React.FC<CardProps> = ({ title, actions, className = "", children, ...rest }) => (
  <section className={`vm-card ${className}`.trim()} {...rest}>
    {(title || actions) && (
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", marginBottom: "12px" }}>
        {title && <h2 style={{ margin: 0, fontSize: "14.5px", fontWeight: 700 }}>{title}</h2>}
        {actions && <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>{actions}</div>}
      </div>
    )}
    {children}
  </section>
);
