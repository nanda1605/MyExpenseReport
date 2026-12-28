// The web app manifest, which lets a phone install the app. vite.config.ts builds it in.
// `base` is the path the app is served at, such as /ExpenseReport/.
export const manifest = (base: string) => ({
  id: base,
  name: 'Expense Tracker',
  short_name: 'Expenses',
  description: 'Family income and expenses',
  lang: 'en',
  display: 'standalone' as const,
  scope: base,
  start_url: base,
  theme_color: '#0f766e',
  background_color: '#f8fafc',
  // Relative to the manifest, which is served at `base`.
  icons: [
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' as const },
  ],
});
