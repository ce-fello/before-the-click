export function ScanIcon({ small = false }: { small?: boolean }) {
  return (
    <svg
      width={small ? 22 : 38}
      height={small ? 22 : 38}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
    >
      <path d="M5 15V6h9M26 6h9v9M35 26v9h-9M14 35H5v-9" stroke="currentColor" strokeWidth="3" />
      <rect x="12" y="12" width="12" height="12" rx="5" stroke="currentColor" strokeWidth="3" />
      <path d="m23 23 7 7" stroke="currentColor" strokeWidth="3" />
    </svg>
  )
}
