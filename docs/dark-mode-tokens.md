# Dark Mode Tokens

This document describes the dark mode tokens for Stellar hooks UI components.

## Light and Dark Mode Switching

To switch between light and dark themes, use the following CSS variable:

```css
:root {
  --color-scheme: light;
}

[data-theme='dark'] {
  --color-scheme: dark;
}
```

## Color Tokens

### Light Mode
- `--color-background`: #ffffff
- `--color-text`: #000000
- `--color-primary`: #0066cc

### Dark Mode
- `--color-background`: #121212
- `--color-text`: #ffffff
- `--color-primary**: #0099ff

## Component Styling

Components should respect the color scheme using CSS variables:
