/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Noto Sans Armenian', 'Noto Sans SC', 'sans-serif'],
        display: ['"Plus Jakarta Sans"', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#eef4ff', 100: '#dbe6ff', 200: '#bfd3ff', 300: '#93b4ff', 400: '#6a8cff',
          500: '#4f66fb', 600: '#3b47f0', 700: '#3137d4', 800: '#2b30aa', 900: '#292f86',
        },
        ink: {
          50: '#f7f7f9', 100: '#eeeef2', 200: '#d9dae2', 300: '#b8bac8', 400: '#8f92a6', 500: '#6e7189',
          600: '#565970', 700: '#45475b', 800: '#2a2b38', 900: '#17181f', 950: '#0c0c12',
        },
      },
      boxShadow: {
        soft: '0 1px 2px rgba(16,18,40,.04), 0 8px 24px -8px rgba(16,18,40,.12)',
        glow: '0 0 0 1px rgba(99,102,241,.25), 0 10px 40px -10px rgba(99,102,241,.55)',
      },
      keyframes: {
        'fade-up': { from: { opacity: 0, transform: 'translateY(8px)' }, to: { opacity: 1, transform: 'none' } },
        'ring-pulse': { '0%': { transform: 'scale(1)', opacity: 0.6 }, '100%': { transform: 'scale(1.9)', opacity: 0 } },
        float: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-10px)' } },
        shimmer: { from: { backgroundPosition: '200% 0' }, to: { backgroundPosition: '-200% 0' } },
      },
      animation: {
        'fade-up': 'fade-up .45s cubic-bezier(.2,.7,.2,1) both',
        'ring-pulse': 'ring-pulse 1.6s cubic-bezier(.2,.7,.2,1) infinite',
        float: 'float 6s ease-in-out infinite',
        shimmer: 'shimmer 2.2s linear infinite',
      },
    },
  },
  plugins: [],
};
