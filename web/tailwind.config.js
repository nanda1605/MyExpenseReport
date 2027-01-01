const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: Object.fromEntries(
        ['bg', 'fg', 'surface', 'expense', 'income', 'gain', 'accent', 'muted', 'scrim'].map((n) => [n, token(n)]),
      ),
    },
  },
  plugins: [],
};
