# stellar-hooks brand kit

## Logo

| File | Use |
| --- | --- |
| [`logo.svg`](./logo.svg) | Horizontal lockup (mark + wordmark) for docs headers and READMEs |
| [`logo-mark.svg`](./logo-mark.svg) | Square mark for avatars, favicons and npm |
| [`social-preview.svg`](./social-preview.svg) | 1280×640 social preview source (see below) |

The mark is a hook-shaped pair of crossing lines (a "link") with a gold star dot.

## Colors

| Name | Hex | Use |
| --- | --- | --- |
| Indigo | `#4f46e5` | Primary: mark, buttons, links |
| Night | `#0f172a` | Dark backgrounds, wordmark on light |
| Slate | `#94a3b8` | Secondary text on dark |
| Star | `#fbbf24` | Accent only (the star dot, highlights) |
| Snow | `#f8fafc` | Text on dark |

## Typography

System UI stack for headings and body (`system-ui, -apple-system, "Segoe UI", sans-serif`), a
monospace stack (`ui-monospace, Menlo, monospace`) for code.

## Usage

- Keep clear space around the logo equal to the height of the star dot ×4.
- Minimum size: mark 16px, lockup 120px wide.
- Don't recolor the mark outside the palette, stretch it, or put it on low-contrast backgrounds.
- Use the white-on-indigo mark on dark backgrounds as is; on light backgrounds use `logo.svg`.

## Setting the repository social preview

GitHub only accepts PNG/JPG/GIF for the social preview, and the upload is a repository setting (not
a file in the repo). Export `social-preview.svg` at 1280×640 and upload it under
**Settings → General → Social preview**:

```bash
npx --yes sharp-cli -i docs/brand/social-preview.svg -o docs/brand/social-preview.png
```
