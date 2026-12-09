import React from "react";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
}

export const Input: React.FC<InputProps> = ({
  id,
  label,
  helperText,
  error,
  className = "",
  ...rest
}) => {
  const inputId = id || React.useId();
  const descId = error || helperText ? `${inputId}-desc` : undefined;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
      {label && (
        <label htmlFor={inputId} style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--vm-muted)" }}>
          {label}
        </label>
      )}
      <input
        id={inputId}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={descId}
        className={`vm-input ${className}`.trim()}
        {...rest}
      />
      {(error || helperText) && (
        <span
          id={descId}
          role={error ? "alert" : undefined}
          style={{ fontSize: "11.5px", color: error ? "#f87171" : "var(--vm-muted)" }}
        >
          {error || helperText}
        </span>
      )}
    </div>
  );
};
