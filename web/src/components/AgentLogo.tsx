/** The mark of V, Vane's agent: the split V from the Vane logo inside a chat bubble. Same colors in both themes. */
export function AgentLogo({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none" aria-hidden="true" className={className}>
      <path
        d="M72 12H184A60 60 0 0 1 244 72V144A60 60 0 0 1 184 204H112L56 248V202A60 60 0 0 1 12 144V72A60 60 0 0 1 72 12Z"
        fill="#E4F222"
      />
      <g fill="#0C0A08" transform="translate(37 13) scale(0.7)">
        <path d="M36 42L90 42L132 199L102 222Z" />
        <path d="M142 134L194 44L224 44L158 174Z" />
      </g>
    </svg>
  );
}
