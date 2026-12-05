// Tailwind covers layout, spacing and type here. Colour does not live in this
// file: the palette is in src/theme/colors.ts and reaches the page as CSS
// custom properties set by ThemeProvider, so a token has one home and the two
// themes cannot drift apart.
//
// The scales below repeat src/theme/spacing.ts and src/theme/typography.ts.
// src/theme/tokens.test.ts asserts they agree.

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      spacing: {
        xs: '0.25rem',
        sm: '0.5rem',
        md: '1rem',
        lg: '1.5rem',
        xl: '2rem',
        '2xl': '3rem',
      },
      fontSize: {
        xs: '0.75rem',
        sm: '0.875rem',
        base: '1rem',
        lg: '1.125rem',
        xl: '1.25rem',
        '2xl': '1.5rem',
        '3xl': '1.875rem',
      },
    },
  },
  plugins: [],
};
