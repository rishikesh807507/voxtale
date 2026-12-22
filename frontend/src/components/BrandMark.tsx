export function BrandMark({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <div
      className={`${className} rounded-lg bg-[#163026] dark:bg-[#2A5946] text-white flex items-center justify-center shrink-0`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" fill="none" className="w-4 h-4" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
        <path d="M4 12v-2" />
        <path d="M8 16V8" />
        <path d="M12 19V5" />
        <path d="M16 15V9" />
        <path d="M20 12v-1" />
      </svg>
    </div>
  );
}
