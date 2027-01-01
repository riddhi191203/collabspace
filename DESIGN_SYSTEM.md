# Design system

## Directions considered

1. **Presence** (chosen): a calm work surface where the one bold element is people. Named collaborator cursors
   appear in the landing demo, and the logo is a C-shaped space with someone inside it.
2. **Drafting table:** blueprint paper, cobalt ink, graph grid. Distinctive, but the grid competes with dense boards.
3. **Signal room:** dark console with amber. Strong for monitoring, tiring for all-day writing.

## Tokens

Defined as CSS variables in `apps/web/src/app/globals.css`, with a dark set.

| Role            | Light     |
| --------------- | --------- |
| Background      | `#f5f6f8` |
| Ink             | `#151821` |
| Accent (cobalt) | `#2745d6` |

Status and priority colours always come with text or a shape, never colour alone.

## Type

- Bricolage Grotesque: headings on public and onboarding screens.
- Inter: interface.
- JetBrains Mono: task IDs and keyboard hints only.

## Components

Radix primitives with custom styling (no shadcn defaults). Shared pieces are in `components/ui.tsx`.

- `Segmented` for two or three exclusive views. `Menu` for actions. `Dialog` rises from the bottom on phones.
- Selects are native elements. Browsers that support `appearance: base-select` also style the open list.
- `.quiet` makes controls read as text until pointed at. Use it for values edited in place (task properties,
  list cells) and for filter bars.

## Logo

`components/logo.tsx`, repeated in `public/icon.svg`. `apple-icon.png` and `icon-192.png` are renders of it.

## Layout and behaviour

- Each page has its own shape: table for projects, columns for boards, rail and reader for documents and messages.
- Below tablet width the sidebar becomes a drawer and two-pane pages show one pane at a time.
- Touch screens get 40px controls. Actions that appear on hover are always shown there.
- Lists of things sit in one bordered surface with rules between rows, not one card per item.
- Motion is CSS only and is removed under `prefers-reduced-motion`.
- Every drag has a keyboard or menu alternative.

`tests/e2e/accessibility.spec.ts` scans the main screens for WCAG 2.1 A and AA problems in light and dark. That
is not a full audit: it has not been tested with screen reader users.
