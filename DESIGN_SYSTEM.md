# Design system

## Directions considered

1. **Presence** (chosen): a calm work surface where the one bold element is people. Named collaborator cursors
   appear in the landing demo and the logo is two cursors meeting. It comes from what the product does.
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

## Layout and behaviour

- Each page has its own shape: table for projects, columns for boards, rail and reader for documents and messages.
- Below tablet width the sidebar becomes a drawer and two-pane pages show one pane at a time.
- Motion is CSS only and is removed under `prefers-reduced-motion`.
- Every drag has a keyboard or menu alternative.

Accessibility has been designed for (labels, focus outlines, keyboard paths) but not formally audited against
WCAG 2.2 AA.
