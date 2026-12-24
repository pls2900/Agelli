"use client";
// Submit button that asks before a destructive action.
export default function ConfirmButton({ message, children, form, className = "secondary", style }: {
  message: string; children: React.ReactNode; form?: string; className?: string; style?: React.CSSProperties;
}) {
  return (
    <button
      form={form}
      className={className}
      style={style}
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    >
      {children}
    </button>
  );
}
