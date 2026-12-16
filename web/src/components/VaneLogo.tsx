export function VaneLogo({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 256 256"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path d="M36 42L90 42L132 199L102 222Z" fill="currentColor" />
      <path d="M142 134L194 44L224 44L158 174Z" fill="var(--accent)" />
    </svg>
  );
}
