export function initTheme(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', 'lavender-daylight');
  document.documentElement.style.colorScheme = 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', '#F3EFF7');
  }
}

export function setAmbientGlowColors(primary?: string | null, secondary?: string | null): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (primary) {
    root.style.setProperty('--ambient-glow-1', `color-mix(in srgb, ${primary} 14%, #E4D4F4)`);
  } else {
    root.style.removeProperty('--ambient-glow-1');
  }
  if (secondary) {
    root.style.setProperty('--ambient-glow-2', `color-mix(in srgb, ${secondary} 14%, #FFE0CC)`);
  } else {
    root.style.removeProperty('--ambient-glow-2');
  }
}
