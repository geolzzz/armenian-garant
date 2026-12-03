/** Mark: the Armenian letter Ի (for իրավունք, "law") in an arch. */
export default function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--primary)" />
      <path
        d="M8 25V14a8 8 0 0 1 16 0v11"
        fill="none"
        stroke="var(--accent)"
        strokeWidth="2.4"
      />
      <text
        x="16"
        y="23.5"
        textAnchor="middle"
        fontSize="14"
        fontWeight="700"
        fill="var(--primary-fg)"
        fontFamily="var(--font-serif)"
      >
        Ի
      </text>
    </svg>
  );
}
