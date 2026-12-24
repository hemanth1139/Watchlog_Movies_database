/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: 'var(--wl-bg)',
        surface: 'var(--wl-surface)',
        'surface-2': 'var(--wl-surface-2)',
        'surface-hover': 'var(--wl-surface-2)',
        border: 'var(--wl-border)',
        accent: 'var(--wl-accent)',
        'accent-hover': 'var(--wl-accent-hover)',
        'accent-pressed': 'var(--wl-accent-pressed)',
        'accent-text': 'var(--wl-accent-text)',
        'on-accent': 'var(--wl-on-accent)',
        active: 'var(--wl-active)',
        'on-active': 'var(--wl-on-active)',
        primary: 'var(--wl-text)',
        secondary: 'var(--wl-muted)',
        danger: 'var(--wl-danger)',
        success: 'var(--wl-success)',
        rating: 'var(--wl-rating)',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Fraunces', 'Georgia', 'serif'],
      },
      borderRadius: {
        'wl-md': '12px',
        wl: '8px',
        'wl-sm': '8px',
      },
      transitionDuration: {
        wl: '180ms',
      },
    },
  },
  plugins: [],
}
