import type { Config } from 'tailwindcss';

// Colours come from the Axis Home logo: charcoal #231F20 and grey #A6A5A5 on warm off-white.
// The surface/ink/line tokens are CSS variables (globals.css) so dark mode needs no per-class overrides.
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: 'class',
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: '#231f20', dark: '#000000', light: '#f3f1ee', gray: '#a6a5a5' },
        page: token('page'),
        surface: token('surface'),
        soft: token('soft'),
        line: token('line'),
        ink: token('ink'),
        muted: token('muted'),
        good: token('good'),
        bad: token('bad'),
        series: token('series-2'),
      },
      fontFamily: { sans: ['Cairo', 'Segoe UI', 'Tahoma', 'Arial', 'sans-serif'] },
    },
  },
  plugins: [],
};
export default config;
