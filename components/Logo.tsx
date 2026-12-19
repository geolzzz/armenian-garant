/** Mark: an open code book seen from the spine, with the Armenian letter Ի (իրավունք, "law"). */
export default function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <path d="M3 6.5 16 9v19L3 25.5Z" fill="currentColor" opacity="0.92" />
      <path d="M29 6.5 16 9v19l13-2.5Z" fill="currentColor" opacity="0.7" />
      <path d="M16 9v19" stroke="var(--accent)" strokeWidth="1.6" />
      <text
        x="9.4"
        y="21.5"
        textAnchor="middle"
        fontSize="11"
        fontWeight="700"
        fill="var(--band)"
        fontFamily="var(--font-serif)"
      >
        Ի
      </text>
    </svg>
  );
}
