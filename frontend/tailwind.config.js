/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
      },
      colors: {
        canvas: {
          DEFAULT: '#FAF9F6',
          dark: '#0E110F',
        },
        surface: {
          DEFAULT: '#FFFFFF',
          dark: '#151916',
        },
        forest: {
          DEFAULT: '#163026',
          hover: '#1F4234',
          soft: '#EBF1EE',
          dark: '#2A5946',
        },
        ink: {
          DEFAULT: '#111312',
          muted: '#5C625E',
          light: '#8A908C',
        },
        line: {
          DEFAULT: '#E5E6E2',
          dark: '#252B27',
        },
      },
      boxShadow: {
        soft: '0 1px 2px rgba(17, 19, 18, 0.04), 0 6px 20px -12px rgba(17, 19, 18, 0.08)',
        card: '0 1px 3px rgba(17, 19, 18, 0.04)',
      },
    },
  },
  plugins: [],
};
