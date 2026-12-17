/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: { pitch: { 950: '#050a07', 900: '#0a110d', 800: '#0f1a14', 700: '#15251c', 600: '#1d3328' }, brand: { 400: '#4ade80', 500: '#22c55e', 600: '#16a34a' } },
      fontFamily: { display: ['"Barlow Condensed"', 'Impact', 'sans-serif'], sans: ['Inter', 'system-ui', 'sans-serif'] },
      keyframes: {
        pop: { '0%': { transform: 'scale(.6)', opacity: 0 }, '60%': { transform: 'scale(1.15)', opacity: 1 }, '100%': { transform: 'scale(1)' } },
        bump: { '0%,100%': { transform: 'scale(1)' }, '50%': { transform: 'scale(1.12)', color: '#4ade80' } },
        goal: { '0%': { opacity: 0, transform: 'scale(.3) rotate(-6deg)' }, '15%': { opacity: 1, transform: 'scale(1.1) rotate(2deg)' }, '80%': { opacity: 1 }, '100%': { opacity: 0, transform: 'scale(1.5)' } },
        slideup: { from: { transform: 'translateY(12px)', opacity: 0 }, to: { transform: 'translateY(0)', opacity: 1 } },
        stamp: { '0%': { transform: 'scale(3) rotate(-18deg)', opacity: 0 }, '60%': { transform: 'scale(.95) rotate(-12deg)', opacity: 1 }, '100%': { transform: 'scale(1) rotate(-12deg)', opacity: 1 } },
        glow: { '0%,100%': { boxShadow: '0 0 0 0 rgba(34,197,94,.5)' }, '50%': { boxShadow: '0 0 24px 4px rgba(34,197,94,.35)' } },
      },
      animation: { pop: 'pop .35s ease-out', bump: 'bump .4s ease-out', goal: 'goal 2.6s ease-out forwards', slideup: 'slideup .25s ease-out', stamp: 'stamp .5s ease-out forwards', glow: 'glow 1.6s infinite' },
    },
  },
  plugins: [],
}
