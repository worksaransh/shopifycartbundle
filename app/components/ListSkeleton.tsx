/**
 * Loading placeholder for admin lists (UX rule 1: every list has loading, empty, error and populated states).
 * Announced to assistive tech via aria-busy and a visible label; no motion, so it respects reduced-motion by default.
 */
export function ListSkeleton({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <s-section>
      <div aria-busy="true" role="status" style={{ display: "grid", gap: "12px" }}>
        <s-text>{label}</s-text>
        {Array.from({ length: rows }, (_, i) => (
          <div
            key={i}
            aria-hidden="true"
            style={{
              blockSize: "40px",
              borderRadius: "8px",
              background: "var(--p-color-bg-surface-secondary, #f1f1f1)",
            }}
          />
        ))}
      </div>
    </s-section>
  );
}
