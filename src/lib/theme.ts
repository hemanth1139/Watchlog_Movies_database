export function initTheme(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', 'velvet-dusk');
  document.documentElement.style.colorScheme = 'dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', '#2A1B2E');
  }
}

export function setAmbientGlowColors(primary?: string | null, secondary?: string | null): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (primary) {
    root.style.setProperty('--ambient-glow-1', primary);
  } else {
    root.style.removeProperty('--ambient-glow-1');
  }
  if (secondary) {
    root.style.setProperty('--ambient-glow-2', secondary);
  } else {
    root.style.removeProperty('--ambient-glow-2');
  }
}
