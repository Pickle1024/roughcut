type StageItem = {
  name: string;
  state: "approved" | "awaiting" | "empty";
  open?: number;
};

// Automatic stage strip (PLAN decision 27): a deliverable is approved when its
// LATEST version is approved; a newer upload puts it back to awaiting. Read-only.
export default function StageBar({ items, showOpen = false }: { items: StageItem[]; showOpen?: boolean }) {
  if (items.length === 0) return null;
  const approved = items.filter((i) => i.state === "approved").length;
  const complete = approved === items.length;
  return (
    <div className="stage-bar" role="status">
      <span className="stage-title">
        {complete
          ? "Complete — all deliverables approved"
          : `${approved} of ${items.length} deliverables approved`}
      </span>
      <span className="stage-chips">
        {items.map((i) => (
          <span key={i.name} className={`stage-chip ${i.state}`}>
            <span className="stage-dot" aria-hidden="true" />
            {i.name}
            {" · "}
            {i.state === "approved" ? "approved" : i.state === "awaiting" ? "awaiting approval" : "not started"}
            {showOpen && i.state === "awaiting" && (i.open ?? 0) > 0 ? ` · ${i.open} open` : ""}
          </span>
        ))}
      </span>
    </div>
  );
}
