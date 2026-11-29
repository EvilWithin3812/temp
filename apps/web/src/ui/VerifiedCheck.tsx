/** Cobalt verified-student check, shown next to an enrollment number. */
export function VerifiedCheck({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label="Verified student">
      <circle cx="12" cy="12" r="11" fill="var(--cobalt)" />
      <path d="M7 12.5l3.3 3.2L17 9" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
