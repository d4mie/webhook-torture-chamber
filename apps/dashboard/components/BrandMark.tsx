/**
 * The chamber mark: a signal spike pinned between two pressure brackets.
 * Original artwork; the same geometry lives in app/icon.svg.
 */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="8" className="brand-mark-bg" />
      <path d="M10 7.5H7.5v17H10M22 7.5h2.5v17H22" className="brand-mark-bracket" />
      <path d="M8.5 17h3.2l2.1-6.2 3.9 11 2.4-7.3 1.1 2.5h2.3" className="brand-mark-pulse" />
    </svg>
  );
}
