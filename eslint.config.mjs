import nextVitals from 'eslint-config-next/core-web-vitals';

const config = [
  ...nextVitals,
  { ignores: ['.next/**', 'next-env.d.ts'] },
  // set-state-in-effect is a performance hint for the React compiler (not enabled here).
  { rules: { 'react/no-unescaped-entities': 'off', 'react-hooks/set-state-in-effect': 'off' } },
];
export default config;
