# MaxGym Mobile UI Direction

- Product: mobile member and cashier app for 3DGYM.
- Audience: gym members managing memberships and front-office staff validating accounts and payments.
- Palette: orange `#F97316` and navy `#111827` are the fixed brand colors; green, amber, and red communicate the exact account or payment state. The pale grey canvas keeps dense operational information readable.
- Typography: Barlow Condensed gives headings a training-floor character; DM Sans keeps form labels, amounts, and transaction details easy to scan.
- Icons: Bootstrap Icons use direct symbols for navigation, receipts, activity, profile, and form actions; they label tasks rather than decorate cards.
- Layout: phone screens use a full-width shell and bottom navigation; tablet screens from 768px use two-column content; desktop screens from 1024px use a full-width workspace with no side gaps and a left navigation rail. Admin entry and modules are private under `/admin/`.
- Rhythm: ENERGY 2 / RHYTHM 2 / MOTION 1. Strong status and price focal points, compact task sections, and restrained hover, press, and focus states.
- Visual assets: no unapproved photos or profile imagery; the 3DGYM name is rendered as text and demo identities use initials.
- Motif: the single outlined circle on the login hero recalls a weight plate and gives the brand mark a clear counterpoint without adding imagery.
- Storage: demo-only browser `localStorage`; no server or database connection.