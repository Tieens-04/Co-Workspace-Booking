---
version: alpha
name: Co-Space Working
description: Matte stone-grey tonal architecture from Stitch Loop elevated with refractive Liquid Glass chrome for coworking room discovery, real-time 30-minute slot booking, and operations management.
colors:
  background: '#d9d9d9'
  surface: '#f2f3f5'
  surface-elevated: '#ffffff'
  terminal: '#000000'
  on-surface: '#07060c'
  on-surface-variant: 'rgba(7, 6, 12, 0.62)'
  on-background: 'rgba(7, 6, 12, 0.78)'
  primary: '#4f44e1'
  primary-ink: '#4338ca'
  primary-soft: '#d1cef6'
  glass-bloom: '#aef5ed'
  glass-bloom-variant: '#b8baf8'
  glass-bloom-tint: 'rgba(255, 248, 228, 0.72)'
  glass-surface: 'rgba(242, 243, 245, 0.58)'
  glass-surface-bright: 'rgba(255, 255, 255, 0.68)'
  outline: '#6c6b76'
  outline-variant: 'rgba(7, 6, 12, 0.1)'
  outline-tint: 'rgba(255, 255, 255, 0.36)'
  outline-bright: 'rgba(255, 255, 255, 0.68)'
  scrim: 'rgba(7, 6, 12, 0.42)'
  error: '#b42318'
  status-confirmed: '#4338ca'
  status-confirmed-container: '#e9e7fd'
  status-confirmed-container-border: '#c5bff9'
  status-success: '#0f5c4d'
  status-success-container: '#e6faf7'
  status-success-container-border: '#9be8dc'
  status-cancelled: '#b42318'
  status-cancelled-container: '#fef1f0'
  status-cancelled-container-border: '#fbcfcb'
  status-noshow: '#8a3b0b'
  status-noshow-container: '#fff6e5'
  status-noshow-container-border: '#f3d5a2'
  status-warning: '#92400e'
  status-warning-container: '#fef3c7'
  status-warning-container-border: '#f3c969'
  status-unpaid: '#3c3b47'
  status-unpaid-container: '#e9eaee'
  status-unpaid-container-border: '#767584'
  status-maintenance: '#3b4657'
  status-maintenance-container: '#eaedf2'
  status-maintenance-container-border: '#c5cdd9'
typography:
  sans:
    fontFamily: Google Sans Flex
  mono:
    fontFamily: Google Sans Code
  headline-display:
    fontFamily: Google Sans Flex
    fontSize: 88px
    fontWeight: 400
    lineHeight: 1.25
    letterSpacing: '-0.02em'
  headline-lg:
    fontFamily: Google Sans Flex
    fontSize: 60px
    fontWeight: 400
    lineHeight: 1.12
    letterSpacing: '-0.02em'
  headline-md:
    fontFamily: Google Sans Flex
    fontSize: 36px
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: '-0.01em'
  headline-sm:
    fontFamily: Google Sans Flex
    fontSize: 33px
    fontWeight: 400
    lineHeight: 1.24
    letterSpacing: '-0.01em'
  body-lg:
    fontFamily: Google Sans Flex
    fontSize: 23px
    fontWeight: 400
    lineHeight: 1.35
    letterSpacing: '-0.01em'
  body-md:
    fontFamily: Google Sans Flex
    fontSize: 18px
    fontWeight: 400
    lineHeight: 1.44
  body-sm:
    fontFamily: Google Sans Flex
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.45
  kicker-lg:
    fontFamily: Google Sans Code
    fontSize: 27px
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: '0.1em'
  label-md:
    fontFamily: Google Sans Code
    fontSize: 13.5px
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: '0.04em'
  label-sm:
    fontFamily: Google Sans Code
    fontSize: 11.5px
    fontWeight: 400
    lineHeight: 1.3
    letterSpacing: '0.04em'
    fontFeature: '"tnum" 1'
  badge:
    fontFamily: Google Sans Code
    fontSize: 10.5px
    fontWeight: 500
    lineHeight: 1.0
    letterSpacing: '0.03em'
  numeric-metric:
    fontFamily: Google Sans Flex
    fontSize: 36px
    fontWeight: 400
    lineHeight: 1.05
    letterSpacing: '-0.02em'
    fontFeature: '"tnum" 1'
  mono-code:
    fontFamily: Google Sans Code
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.4
    fontFeature: '"tnum" 1'
rounded:
  xs: 4px
  sm: 12px
  md: 16px
  lg: 24px
  xl: 36px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  card-padding: 28px
  grid-gap: 30px
  section-gap: 120px
  container-max: 1152px
  admin-max: 1360px
  touch-min: 44px
components:
  button-glass-primary:
    backgroundColor: '{colors.glass-bloom}'
    textColor: '{colors.on-surface}'
    typography: '{typography.body-sm}'
    rounded: '{rounded.full}'
    height: 44px
    padding: 24px
  button-secondary:
    backgroundColor: '{colors.surface-elevated}'
    textColor: '{colors.on-surface}'
    typography: '{typography.body-sm}'
    rounded: '{rounded.full}'
    height: 44px
    padding: 20px
  button-destructive:
    backgroundColor: '{colors.error}'
    textColor: '{colors.surface-elevated}'
    typography: '{typography.body-sm}'
    rounded: '{rounded.full}'
    height: 44px
    padding: 20px
  nav-glass-bar:
    backgroundColor: '{colors.glass-surface-bright}'
    textColor: '{colors.on-surface}'
    typography: '{typography.body-sm}'
    rounded: '{rounded.full}'
    height: 56px
    padding: 16px
  card-bento:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.on-surface}'
    rounded: '{rounded.lg}'
    padding: 28px
  card-liquid-glass:
    backgroundColor: '{colors.glass-surface}'
    textColor: '{colors.on-surface}'
    rounded: '{rounded.xl}'
    padding: 24px
  card-terminal:
    backgroundColor: '{colors.terminal}'
    textColor: '{colors.surface-elevated}'
    typography: '{typography.mono-code}'
    rounded: '{rounded.md}'
    padding: 18px
  overlay-scrim:
    backgroundColor: '{colors.scrim}'
  chip-slot:
    backgroundColor: '{colors.surface-elevated}'
    textColor: '{colors.on-surface}'
    typography: '{typography.mono-code}'
    rounded: '{rounded.full}'
    height: 44px
    padding: 14px
  chip-slot-selected:
    backgroundColor: '{colors.primary-soft}'
    textColor: '{colors.primary-ink}'
    typography: '{typography.mono-code}'
    rounded: '{rounded.full}'
    height: 44px
    padding: 14px
  badge-confirmed:
    backgroundColor: '{colors.status-confirmed-container}'
    textColor: '{colors.status-confirmed}'
    typography: '{typography.badge}'
    rounded: '{rounded.full}'
    padding: 8px
  badge-success:
    backgroundColor: '{colors.status-success-container}'
    textColor: '{colors.status-success}'
    typography: '{typography.badge}'
    rounded: '{rounded.full}'
    padding: 8px
  badge-cancelled:
    backgroundColor: '{colors.status-cancelled-container}'
    textColor: '{colors.status-cancelled}'
    typography: '{typography.badge}'
    rounded: '{rounded.full}'
    padding: 8px
  badge-noshow:
    backgroundColor: '{colors.status-noshow-container}'
    textColor: '{colors.status-noshow}'
    typography: '{typography.badge}'
    rounded: '{rounded.full}'
    padding: 8px
  badge-warning:
    backgroundColor: '{colors.status-warning-container}'
    textColor: '{colors.status-warning}'
    typography: '{typography.badge}'
    rounded: '{rounded.full}'
    padding: 8px
  badge-unpaid:
    backgroundColor: '{colors.status-unpaid-container}'
    textColor: '{colors.status-unpaid}'
    typography: '{typography.badge}'
    rounded: '{rounded.full}'
    padding: 8px
  badge-maintenance:
    backgroundColor: '{colors.status-maintenance-container}'
    textColor: '{colors.status-maintenance}'
    typography: '{typography.badge}'
    rounded: '{rounded.full}'
    padding: 8px
  input-field:
    backgroundColor: '{colors.surface-elevated}'
    textColor: '{colors.on-surface}'
    typography: '{typography.body-sm}'
    rounded: '{rounded.sm}'
    height: 44px
    padding: 14px
---

# Co-Space Working Design System

## Overview

**Co-Space Working** is a coworking room discovery, real-time 30-minute availability and instant booking, payment and check-in confirmation, customer booking history, and operations admin console platform.

The visual direction pairs **Stitch Loop's** quietly luminous matte stone-grey tonal architecture with selective refractive **Liquid Glass** chrome. Calm matte surfaces carry high-density operational views, booking schedules, and admin tables without visual noise, while translucent refractive glass calls attention to floating navigation, primary conversion actions, sticky reservation summaries, and modal overlays.

## Colors

- **Proportional Surface Hierarchy**: Keep the continuous matte `background` stone-grey canvas across roughly 74% of the viewport from hero to footer, avoiding alternating full-bleed dark bands. Lift content into `surface` bento panels (~14%) and crisp `surface-elevated` inner chips (~4%) through clean tonal stepping rather than heavy grey shadows.
- **Ink & Indigo Accents**: Use `on-surface` for primary headings, body copy, and core figures; reserve `on-surface-variant` for supporting descriptions and axis metadata, and `on-background` for uppercase section kickers. Restrict `primary` indigo strictly to active kickers, live occupancy rings, focus outlines, metric deltas, and active progress steps, with `primary-ink` paired on `primary-soft` pills and selected time slots.
- **Iridescent Glass & Dark Contrast Anchors**: Apply `glass-bloom` and `glass-bloom-variant` solely to Liquid Glass primary CTAs, active spotlight cards, and subtle ambient hero or footer refraction—never as full-page fills. Reserve `terminal` black strictly for high-contrast compact blocks: booking receipt headers (`CS-YYYYMMDD-XXXX`), QR payment blocks, admin audit/email payload views, and the brand mark pill.
- **Semantic Status System**: All booking (`CONFIRMED`, `COMPLETED`, `CANCELLED`, `NO_SHOW`), payment (`UNPAID`, `PAID`, `PARTIALLY_REFUNDED`, `REFUNDED`), closure/warning, and room (`AVAILABLE`, `MAINTENANCE`, `ARCHIVED`) states map to the seven semantic `status-*` token groups (`confirmed`, `success`, `cancelled`, `noshow`, `warning`, `unpaid`, `maintenance`). Every badge pairs color with a visible Vietnamese text label (`PAID` adds a check icon, `UNPAID` uses a dashed border, and booked time slots use a diagonal hatch pattern).
- **Contrast Invariant**: Every foreground/background pair (including text rendered over Liquid Glass composites) must meet WCAG AA (≥ 4.5:1), and interactive control borders (`outline`) must meet ≥ 3:1.

## Themes

The application supports `light`, `dark`, and `system` modes persisted in `localStorage['cospace-theme']`. An inline pre-paint script applies `.dark` and `color-scheme` on `<html>` before first render to prevent flashes, and intentional theme switches cross-fade over `320ms` (`cubic-bezier(0.22, 1, 0.36, 1)`) when reduced motion is not active. Because the current `DESIGN.md` schema does not encode multi-mode token blocks in frontmatter, exact dark-mode token values are preserved below:

| Token                                 | Light                       | Dark                        |
| ------------------------------------- | --------------------------- | --------------------------- |
| `background`                          | `#d9d9d9`                   | `#0c0c10`                   |
| `surface`                             | `#f2f3f5`                   | `#16171f`                   |
| `surface-elevated`                    | `#ffffff`                   | `#20222d`                   |
| `terminal`                            | `#000000`                   | `#000000`                   |
| `on-surface`                          | `#07060c`                   | `#f2f3f5`                   |
| `on-surface-variant`                  | `rgba(7, 6, 12, 0.62)`      | `rgba(242, 243, 245, 0.66)` |
| `on-background`                       | `rgba(7, 6, 12, 0.78)`      | `rgba(242, 243, 245, 0.82)` |
| `primary`                             | `#4f44e1`                   | `#8b82f6`                   |
| `primary-ink`                         | `#4338ca`                   | `#d8d4ff`                   |
| `primary-soft`                        | `#d1cef6`                   | `#27225c`                   |
| `glass-bloom`                         | `#aef5ed`                   | `#6ee7dd`                   |
| `glass-bloom-variant`                 | `#b8baf8`                   | `#8b82f6`                   |
| `glass-bloom-tint`                    | `rgba(255, 248, 228, 0.72)` | `rgba(174, 245, 237, 0.24)` |
| `glass-surface`                       | `rgba(242, 243, 245, 0.58)` | `rgba(28, 30, 42, 0.62)`    |
| `glass-surface-bright`                | `rgba(255, 255, 255, 0.68)` | `rgba(34, 37, 52, 0.74)`    |
| `outline`                             | `#6c6b76`                   | `#7d7f91`                   |
| `outline-variant`                     | `rgba(7, 6, 12, 0.1)`       | `rgba(255, 255, 255, 0.12)` |
| `outline-tint`                        | `rgba(255, 255, 255, 0.36)` | `rgba(255, 255, 255, 0.08)` |
| `outline-bright`                      | `rgba(255, 255, 255, 0.68)` | `rgba(255, 255, 255, 0.16)` |
| `scrim`                               | `rgba(7, 6, 12, 0.42)`      | `rgba(0, 0, 0, 0.66)`       |
| `error`                               | `#b42318`                   | `#f97066`                   |
| `status-confirmed`                    | `#4338ca`                   | `#b4afff`                   |
| `status-confirmed-container`          | `#e9e7fd`                   | `#1c1a42`                   |
| `status-confirmed-container-border`   | `#c5bff9`                   | `#39337d`                   |
| `status-success`                      | `#0f5c4d`                   | `#7cf0dc`                   |
| `status-success-container`            | `#e6faf7`                   | `#0d2b26`                   |
| `status-success-container-border`     | `#9be8dc`                   | `#1d574c`                   |
| `status-cancelled`                    | `#b42318`                   | `#fda29b`                   |
| `status-cancelled-container`          | `#fef1f0`                   | `#3b1412`                   |
| `status-cancelled-container-border`   | `#fbcfcb`                   | `#5e2420`                   |
| `status-noshow`                       | `#8a3b0b`                   | `#fdc66b`                   |
| `status-noshow-container`             | `#fff6e5`                   | `#33240b`                   |
| `status-noshow-container-border`      | `#f3d5a2`                   | `#5a4218`                   |
| `status-warning`                      | `#92400e`                   | `#f7c968`                   |
| `status-warning-container`            | `#fef3c7`                   | `#33250c`                   |
| `status-warning-container-border`     | `#f3c969`                   | `#634818`                   |
| `status-unpaid`                       | `#3c3b47`                   | `#d8d7e0`                   |
| `status-unpaid-container`             | `#e9eaee`                   | `#23242e`                   |
| `status-unpaid-container-border`      | `#767584`                   | `#757789`                   |
| `status-maintenance`                  | `#3b4657`                   | `#bac3d1`                   |
| `status-maintenance-container`        | `#eaedf2`                   | `#1d232d`                   |
| `status-maintenance-container-border` | `#c5cdd9`                   | `#36404f`                   |

## Typography

- **Dual-Family Pairing**: Set all display titles, section headings, card titles, body copy, numeric metrics, and CTAs in `Google Sans Flex` at regular weight (`400`)—never apply bold (`600`–`700`) weights to display or section headings. Set kickers, technical metadata, timestamps, 30-minute time slots, and booking codes in `Google Sans Code` (`400` uppercase for labels and metadata, `500` exclusively for micro status badges).
- **Vietnamese Diacritic Safety**: Keep display and heading line-heights at or above `1.12` (`headline-lg` is widened from Stitch Loop's tight `1.0` ratio to `1.12`, while `headline-display` holds `1.25`) and never clip headings with `overflow: hidden` so stacked Vietnamese diacritics (such as `Ể`, `Ỗ`, `Ợ`) render without cropping.
- **Tabular Numeric Discipline**: Enable `tabular-nums` (`font-feature-settings: "tnum" 1`) across all VND currency totals, 30-minute slot chips, admin KPI counts, occupancy percentages, and booking codes (`CS-YYYYMMDD-XXXX`).

## Layout

- **Public Discovery & Booking Grid (`/`, `/rooms`, `/rooms/:id`, `/bookings`)**: Center page bands inside `container-max` bento grids using `grid-gap` internal spacing and `section-gap` vertical rhythm between major landing and discovery sections.
- **Operations Admin Shell (`/admin/*`)**: Widen the working frame to `admin-max` with a persistent sticky sidebar on desktop (`lg` and above) and a floating Liquid Glass top bar paired with an on-demand `Sheet` drawer on smaller screens. Admin routes keep calm, data-first density with zero marketing scroll animations or parallax effects.
- **Authentication Layout (`/login`, `/register`)**: Pair an atmospheric matte-stone and Liquid Glass showcase panel on desktop with a centered single-column form on mobile.
- **Responsive & Touch Invariants**: Honor `env(safe-area-inset-*)` on floating headers and mobile bottom booking docks. Never duplicate DOM nodes across breakpoints—restage one responsive element or mount overlays dynamically. Keep customer-facing interactive controls (buttons, time-slot chips, inputs, filter pills) at or above `touch-min` height; compact admin table row actions may step down when keyboard focus visibility remains intact.

## Elevation & Depth

- **Matte Tonal Layers (Content Base)**: Primary hierarchy relies on tonal contrast (`background` canvas → `surface` bento card with a hairline `outline-tint` edge → `surface-elevated` inner chip with an `outline-variant` hairline) rather than heavy grey drop shadows.
- **Refractive Liquid Glass (Floating & Interactive Chrome)**: Apply translucent Liquid Glass selectively to floating navigation (`nav-glass-bar`), primary iridescent CTAs (`button-glass-primary`), sticky reservation panels (`card-liquid-glass`), spotlight showcase cards, and overlay dialogs, sheets, or dropdown menus:
  - Frosted fill using `glass-surface` or `glass-surface-bright` with `backdrop-filter: blur(20px) saturate(180%)` (`blur(14px)` on compact pills).
  - Specular refraction edge built from an outer `outline-bright` hairline, a crisp inset top highlight, a warm lower inset bounce (`glass-bloom-tint`), and restrained radial `glass-bloom` → `glass-bloom-variant` caustics at the base of primary CTAs and spotlight surfaces.
  - Limit glass chrome to a single floating plane above matte content; never stack one translucent Liquid Glass surface directly inside another.
- **Tactile Motion Physics**: Primary Liquid Glass CTAs lift `-1.5px` on hover (`180ms cubic-bezier(0.2, 0, 0, 1)`) with a subtle specular bloom and compress slightly (`scale(0.98)`) on press. Live availability rings and active orbital process diagrams follow a smooth `3.1s cubic-bezier(0.48, 0.21, 0.52, 0.79)` sweep. Route transitions cross-fade opacity only so sticky Liquid Glass booking panels stay stably anchored.
- **Reduced Transparency & Motion Fallbacks**: Under `@media (prefers-reduced-transparency: reduce)` or when `backdrop-filter` is unsupported, replace translucent glass fills with opaque `surface-elevated` and a `1px` `outline-variant` border. Under `@media (prefers-reduced-motion: reduce)`, disable orbital sweeps, pulses, and spatial transforms.

## Shapes

Adopt continuous pebble and capsule radii suited to Liquid Glass refraction rather than sharp architectural corners:

- `xs`: Micro metadata tags (zone labels, preview tags).
- `sm`: Native text inputs, selects, date/time controls, and textareas.
- `md`: High-contrast `terminal` receipt blocks, QR payment panels, and inner data widgets.
- `lg`: Standard tonal bento cards (room discovery cards, availability matrices, admin KPI and chart panels).
- `xl`: Hero Liquid Glass showcase cards, sticky booking docks, and modal/sheet containers.
- `full`: Floating Liquid Glass navigation bars, pill buttons, 30-minute time-slot chips, filter pills, and status badges.

## Components

- **Floating Liquid Glass Navigation (`nav-glass-bar`)**: Detached pill bar anchored with safe-area margin over the `background` canvas, combining the dark pill brand mark, centered route links, theme switcher, and account menu; collapses into a glass `Sheet` on mobile viewports.
- **Buttons (`button-glass-primary`, `button-secondary`, `button-destructive`)**: Capsule-shaped controls. Reserve `button-glass-primary` (radial `glass-bloom` → `glass-bloom-variant` luminescence with warm cream inset refraction) for the single primary action per screen (such as room exploration or booking submission). Use `button-secondary` for secondary pill actions and `button-destructive` for cancellation/removal confirmations.
- **Tonal Bento Room & KPI Cards (`card-bento`)**: Matte `surface` containers framed by `outline-tint`, featuring a `Google Sans Code` uppercase `primary` kicker (live availability, capacity, or zone), `headline-sm` title, and `surface-elevated` metric chips. Room photography sits cleanly inside its frame with subtle hover zoom and no dark gradient wash over text.
- **Liquid Glass Sticky Booking Panel (`card-liquid-glass`)**: Sticky reservation summary on `/rooms/:id` and featured spotlight panels on `/`, styled with refractive blur, specular rim, server-aligned VND subtotal calculation, duration readout, and a single `button-glass-primary` confirmation button.
- **30-Minute Time-Slot Grid & Chips (`chip-slot`, `chip-slot-selected`)**: Tabular monospace pills carrying `data-slot-state` (`available`, `selected`, `booked`, `past`, `closed`). Available slots use `surface-elevated`; selected slots transition to `primary-soft` with `primary-ink` text; booked slots render a diagonal hatch pattern with muted ink and block selection; rooms in `MAINTENANCE` disable booking and display a dedicated status notice.
- **Semantic Status Badges (`badge-confirmed`, `badge-success`, `badge-cancelled`, `badge-noshow`, `badge-warning`, `badge-unpaid`, `badge-maintenance`)**: Uppercase `Google Sans Code` capsule badges keyed by `data-status` and the seven semantic status tone groups, always displaying a Vietnamese text label alongside iconography or border cues (`PAID` check icon, `UNPAID` dashed border).
- **Dark Contrast Receipt & Telemetry Card (`card-terminal`)**: Pure `terminal` black surface with subtle light hairline used exclusively for confirmation receipt codes (`CS-YYYYMMDD-XXXX`), QR payment details, and admin audit/email inspection blocks.
- **Native Form Controls & Overlays (`input-field`, `overlay-scrim`)**: Keep `<select>`, checkbox, date/time, and file inputs native with `outline` edges and `2px` `primary` focus rings so keyboard navigation and mobile pickers stay reliable. Use Radix `Dialog`, `AlertDialog`, `Sheet`, and `DropdownMenu` over `overlay-scrim` backdrops strictly for true modal and menu overlays.

## Do's and Don'ts

- **Do** keep roughly 74% of each discovery page on the matte `background` canvas so tonal bento cards and Liquid Glass controls read with effortless clarity.
- **Do** reserve Liquid Glass (backdrop blur, specular rim highlights, cyan-lavender glow) for floating chrome, primary CTAs, sticky booking docks, spotlight cards, and overlays.
- **Do** keep display and section headings at weight `400` (`Google Sans Flex`) with line-height ≥ 1.12 so Vietnamese diacritics never clip, and apply `tabular-nums` to all VND prices, time slots, KPIs, and booking codes.
- **Do** pair every status color with a readable text label (plus check icon for `PAID`, dashed border for `UNPAID`, diagonal hatch for booked slots) and enforce booking rules, pricing, and availability authoritatively on the server.
- **Do** provide opaque `surface-elevated` fallbacks for `prefers-reduced-transparency: reduce` and static state fallbacks for `prefers-reduced-motion: reduce`.
- **Don't** apply bold font weights (`600`–`700`) to display or section headings.
- **Don't** separate bento cards with heavy grey drop shadows when tonal stepping (`background` → `surface` → `surface-elevated`) defines depth.
- **Don't** add alternating full-bleed dark bands across discovery pages (restrict `terminal` black strictly to compact receipt, payload, and brand-pill blocks).
- **Don't** replace the iridescent Liquid Glass CTA with an unaccented flat blue button, or nest translucent Liquid Glass cards inside another translucent Liquid Glass layer.
- **Don't** hardcode hex colors or arbitrary inline styles in React components, or rely on color alone to communicate availability, maintenance, or payment states.
