/** @type {import('tailwindcss').Config} */
// Design tokens — "warehouse ERP" look:
//   ink     graphite frame + text (neutral scale)
//   brand   petrol blue for actions and selection
//   safety  safety yellow, used only to flag priority (Pronto / Transport)
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      colors: {
        ink: {
          50: '#F5F6F8', 100: '#ECEFF2', 200: '#DDE1E6', 300: '#B9C1CB', 400: '#8A95A3',
          500: '#5D6979', 600: '#465263', 700: '#343F4E', 800: '#252F3C', 900: '#1B2430', 950: '#121922',
        },
        brand: {
          50: '#EDF6F8', 100: '#D4EAEF', 200: '#A8D2DD', 300: '#73B3C4', 400: '#3E92A9',
          500: '#1F7A92', 600: '#155E75', 700: '#114C5F', 800: '#0E3C4B', 900: '#0B2F3B',
        },
        canvas: '#F3F4F6',
        safety: { 100: '#FEF7D1', 400: '#FACC15', 600: '#B88A00', 800: '#6B5000' },
      },
      fontSize: { '2xs': ['0.6875rem', { lineHeight: '1rem' }] },
      boxShadow: {
        panel: '0 1px 2px rgba(27,36,48,.06)',
        pop: '0 12px 32px -8px rgba(18,25,34,.28)',
      },
    },
  },
  plugins: [],
};
