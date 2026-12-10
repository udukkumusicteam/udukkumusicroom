import type { Config } from 'tailwindcss';
const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: { extend: { colors: { udukku: { brown: '#C13100', orange: '#C44002', yellow: '#FFF1C5', cream: '#EDE9C5', peach: '#FADFB5', azure: '#082032' } }, fontFamily: { sans: ['Arial', 'sans-serif'] }, boxShadow: { soft: '0 8px 28px rgba(8, 32, 50, .07)' } } },
  plugins: [],
};
export default config;
