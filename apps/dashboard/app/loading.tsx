function Block({ w, h, r }: { w?: string; h: number; r?: number }) {
  return <span className="skeleton" style={{ display: "block", width: w ?? "100%", height: h, borderRadius: r }} />;
}

export default function Loading() {
  return (
    <div className="page" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading the latest run…</span>
      <div className="page-head">
        <div className="page-head-text sk-stack">
          <Block w="140px" h={12} />
          <Block w="min(620px, 100%)" h={40} />
          <Block w="min(520px, 90%)" h={16} />
        </div>
        <Block w="176px" h={40} r={12} />
      </div>
      <div className="scoreboard">
        {[0, 1].map((key) => (
          <div key={key} className="handler-card m-solid sk-stack">
            <div className="sk-row">
              <Block w="40%" h={18} />
              <Block w="88px" h={22} r={999} />
            </div>
            <div className="sk-row">
              <Block w="96px" h={96} r={999} />
              <div className="sk-stack" style={{ flex: 1 }}>
                <Block h={10} r={999} />
                <Block w="70%" h={12} />
              </div>
            </div>
            <Block h={120} r={14} />
            <Block h={56} r={14} />
          </div>
        ))}
      </div>
      <div className="matrix-card m-solid sk-stack">
        <Block w="220px" h={18} />
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="sk-row">
            <Block w="200px" h={14} />
            {Array.from({ length: 6 }, (_, cell) => (
              <Block key={cell} w="22px" h={22} r={6} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
