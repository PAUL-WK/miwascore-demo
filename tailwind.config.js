export default {
  darkMode: 'class',
  content: [
    './index.html',
    './src/**/*.{vue,js,ts,jsx,tsx}',
    './node_modules/primevue/**/*.{vue,js,ts}',
  ],
  theme: {
    extend: {
      fontFamily: { sans: ['Roboto', 'Segoe UI', 'Arial', 'sans-serif'] },
      colors: {
        brand: {
        50: '#eef2f9',
        100: '#d9e2f2',
        200: '#b6c6e5',
        300: '#8aa3d2',
        400: '#5d7cba',
        500: '#3d5f9f',
        600: '#2c4b86',
        700: '#1f3c74',
        800: '#182f5c',
        900: '#122347',
        950: '#0b162d',
        },
      },
    },
  },
  plugins: [
    require('tailwindcss-primeui'),
  ],
}
