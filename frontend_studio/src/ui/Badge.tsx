import React from "react";

export type BadgeVariant = "neutral" | "live" | "soon" | "danger" | "info";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

export const Badge: React.FC<BadgeProps> = ({
  variant = "neutral",
  className = "",
  children,
  ...rest
}) => {
  const variantClass = variant === "neutral" ? "" : `vm-badge--${variant}`;
  return (
    <span className={`vm-badge ${variantClass} ${className}`.trim()} {...rest}>
      {children}
    </span>
  );
};
