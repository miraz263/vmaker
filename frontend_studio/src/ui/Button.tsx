import React from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = "secondary",
  size = "md",
  loading = false,
  disabled,
  className = "",
  children,
  type = "button",
  ...rest
}) => {
  const variantClass =
    variant === "primary"
      ? "vm-btn--primary"
      : variant === "danger"
      ? "vm-btn--danger"
      : variant === "ghost"
      ? "vm-btn--ghost"
      : "";
  const sizeClass = size === "sm" ? "vm-btn--sm" : size === "lg" ? "vm-btn--lg" : "";

  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`vm-btn ${variantClass} ${sizeClass} ${className}`.trim()}
      {...rest}
    >
      {loading ? "Working..." : children}
    </button>
  );
};
