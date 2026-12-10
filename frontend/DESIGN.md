# HarvestX Design

The look and behaviour of every screen. Built once into the theme and the shared components in FE-Step 1 and 3;
later steps reuse those components rather than restyling.

Feel: clean, calm, trustworthy, like a modern SaaS dashboard. Farmers on cheap phones and slow networks, buyers on laptops. Plain words, big
touch targets, numbers easy to read. Every screen looks like the finished product: no placeholder or test labels.

## 1. Colour tokens

Set as CSS variables in `src/index.css` in the shadcn format (Tailwind v4 `@theme inline`). Every token points at a Tailwind palette variable (`var(--color-blue-600)`); no raw hex. Light is `:root`, dark is `.dark` on `<html>`. Theme is `light`, `dark` or `system` (default), kept in `uiStore` and saved in `localStorage` (`harvestx.theme`) only. A small inline script in `index.html` sets the class before first paint. Components use tokens only; no `dark:` classes scattered through them.

Brand is blue with indigo and sky as support. Neutrals are one cool family, slate. No yellow, orange or amber surfaces; amber is only for warning badges and icons.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--background` | slate-50 | slate-950 | Page background (cool grey, not white) |
| `--foreground` | slate-900 | slate-100 | Main text |
| `--card`, `--popover` | white | slate-900 | Cards, dialogs, popovers |
| `--muted` | slate-100 | slate-800 | Table header, subtle panels, neutral badge |
| `--muted-foreground` | slate-600 | slate-400 | Secondary text, hints |
| `--border` | slate-200 | slate-800 | Borders |
| `--input` | slate-300 | slate-700 | Input borders |
| `--primary` | blue-600 | blue-400 | Main buttons, active nav, links |
| `--primary-foreground` | white | slate-950 | Text on primary |
| `--primary-hover` | blue-700 | blue-300 | Hover and pressed primary |
| `--secondary` / `-foreground` | blue-50 / blue-800 | blue-950 / blue-200 | Soft blue panels, selected chips |
| `--accent` / `-foreground` | indigo-50 / indigo-800 | indigo-950 / indigo-200 | Hover fills, highlights, promotion |
| `--destructive` / `-foreground` | red-600 / white | red-600 / white | Destructive buttons |
| `--destructive-bg` / `-text` | red-50 / red-700 | red-950 / red-300 | Danger badge, error panels |
| `--success` / `--success-bg` | green-700 / green-50 | green-300 / green-950 | Success text, icons, badge |
| `--warning` / `--warning-bg` | amber-700 / amber-50 | amber-300 / amber-950 | Warning badge and icon only |
| `--info` / `--info-bg` | sky-700 / sky-50 | sky-300 / sky-950 | Info text, icons, badge |
| `--progress` / `--progress-bg` | violet-700 / violet-50 | violet-300 / violet-950 | In-progress badge |
| `--ring` | blue-500 | blue-400 | Focus ring |
| `--chart-1 .. --chart-5` | blue-600, sky-500, indigo-500, teal-500, violet-500 | blue-400, sky-400, indigo-400, teal-400, violet-400 | Chart series in this order |
| `--sidebar`, `-foreground`, `-primary`, `-accent`, `-border`, `-ring` | white, slate-900, blue-600, blue-50, slate-200, blue-500 | slate-900, slate-100, blue-400, slate-800, slate-800, blue-400 | Sidebar |
| `--skeleton` / `--skeleton-shine` | slate-200 / slate-50 | slate-800 / slate-700 | Skeleton base and the sliding band |

Skeleton: neutral base with a lighter band sliding left to right, 1.5 s loop (`.skeleton` in `index.css`); off under `prefers-reduced-motion`.

Contrast: body text, buttons and badge text reach 4.5:1 in both themes (checked with a script over the token pairs; lowest is 4.72 for success text on its tint in light). The focus ring reaches 3:1 as a non-text indicator.

## 2. Type

- Font: Hind Siliguri (`@fontsource/hind-siliguri`, weights 400, 500, 600, 700), fallback `system-ui, sans-serif`.
  It covers Bengali and Latin, so one font for both languages.
- Base 16 px, line height 1.6 (Bengali needs the room). Never below 14 px, except chart axis labels (12 px).
- Scale: page title `text-2xl font-semibold` (mobile) / `text-3xl` (desktop); section title `text-lg font-semibold`;
  body `text-base`; secondary `text-sm text-muted-foreground`.
- Numbers in tables and money columns: `tabular-nums`, right-aligned.
- Digits follow the language: Bengali digits in Bengali (`Intl` with `bn-BD`), Latin digits in English.

## 3. Space, shape, elevation

- Radius `0.75rem` (`--radius`); buttons and inputs `rounded-lg`, cards `rounded-xl`, badges `rounded-full`.
- Page padding `px-4` mobile, `px-6` desktop; content max width `max-w-6xl mx-auto` (staff tables may use full width).
- Vertical rhythm: `space-y-6` between sections, `space-y-4` inside cards, `gap-4` in grids.
- Cards: `bg-card`, `border`, `shadow-sm`. No heavy shadows.
- Buttons and inputs at least 44 px tall on mobile (`h-11`), 40 px allowed on desktop tables.

## 4. Icons

lucide-react only, 20 px in buttons and lists, 24 px in navigation. Icon plus text for actions; icon-only buttons need
an `aria-label`. Main icons: Home `House`, Browse `Search`, Listings `Sprout`, Orders `Package`, Chat
`MessageCircle`, Demand `ClipboardList`, Payouts `Wallet`, Notifications `Bell`, Account `UserRound`, Delivery
`Truck`, Admin `ShieldCheck`, Prices `TrendingUp`, Support `LifeBuoy`, Loading `Loader2` with `animate-spin`.

## 5. Shared components (built in FE-Step 3, in `components/common`)

| Component | What it does |
|---|---|
| `PageHeader` | Title, optional subtitle, back link on mobile, action buttons on the right |
| `Money` | `formatMoney(value)`; `size` prop; never computes |
| `Quantity` | Amount plus unit name (`১২০ কেজি`) |
| `PricePerUnit` | `৳৪৫ / কেজি`, farmer asking price style (bold foreground) |
| `RetailPrice` | Retail market price: `info` colour, dashed border chip, label "বাজারদর" / "Retail price", market and date. Must never look like `PricePerUnit` (FR-33c) |
| `DateTime`, `RelativeTime` | Dhaka time; relative with `date-fns` (`৩ ঘণ্টা আগে`), full time in a tooltip |
| `StatusBadge` | `kind` (order, payment, delivery, listing, ...) plus `value`; colour and label from the map in section 7 |
| `EmptyState` | Icon, title, one line of help, optional action button |
| `ErrorState` | Message from the error, "Try again" button calling `refetch` |
| `ForbiddenState`, `NotFoundState` | For 403 and 404 |
| `PageSkeleton`, `CardGridSkeleton`, `TableSkeleton`, `StatCardSkeleton` | Loading shapes matching the real layout |
| `TopProgressBar` | Thin primary bar at the very top while background fetches run |
| `LoadingButton` | shadcn `Button` with `Loader2` spinner and disabled while pending |
| `ConfirmDialog` | Title, what will happen, confirm text, optional required reason field; destructive variant |
| `ReasonDialog` | Same, with a required reason (reject, suspend, remove...) |
| `Pagination` | Reads and writes `page` in the URL; shows `total` |
| `DataTable` | TanStack Table + shadcn table: column defs, server paging, filters bar, row click; turns into cards below `md` |
| `FilterBar` | Search box (debounced 300 ms) plus selects, synced to the URL |
| `FileUploader` | Pick or capture, client checks, per-file progress, retry, remove. Limits (types, max size, max count) come in as props |
| `PhotoGallery` | Listing photos: carousel on mobile, main image plus thumbnails on desktop |
| `Timeline` | Order status history and shipment events, newest first |
| `KeyValueList` | Label and value rows for detail pages |
| `StatCard` | Dashboard number with label, icon, optional link |
| `ChartCard` | shadcn `chart` (Recharts) in a card, with title, skeleton, empty state |
| `LocationPicker` | District then upazila selects (`command` searchable) |
| `CropPicker`, `UnitSelect` | Searchable crop select (bn and en names, aliases), unit select |
| `LanguageSwitch` | বাংলা / English toggle |
| `ThemeToggle` | Sun, Moon, Monitor dropdown: Light, Dark, System (labels in `bn.json` and `en.json`); sits next to `LanguageSwitch` |
| `NotificationBell` | Unread count badge, opens the notifications sheet |
| `SuspendedBanner` | Warning banner under the top bar when the account is suspended; links to `/account/suspended` |
| `ServerUnreachableState` | Full-page "cannot reach the server" with a Retry button, used at startup when the network fails |

## 6. Page patterns

- **List page**: `PageHeader` → `FilterBar` → content (`DataTable` for staff, cards for buyer and farmer) →
  `Pagination`. Status tabs on top when the list is mostly filtered by status (orders, listings).
- **Detail page**: `PageHeader` with the status badge → on desktop two columns (main info left, action panel right),
  on mobile one column with the action panel as a sticky bottom bar holding the main action.
- **Form page**: one column, `max-w-2xl`; sections in cards; the submit button at the bottom (sticky on mobile for
  long forms). Long forms (listing create, applications) are a stepper with 3 to 4 steps.
- **Dashboard**: row of `StatCard`s (2 per row on mobile, 4 on desktop) → `ChartCard`s → short lists with "See all".
- **Action panel**: shows only actions allowed for the current role and status; each explains itself in one line
  ("Accept to reserve stock. The buyer then pays.").

## 7. Status colours

Badge variants: `success` (green), `warning` (amber), `info` (sky), `neutral` (grey), `danger` (red),
`progress` (violet).

| Kind | success | warning | info | progress | neutral | danger |
|---|---|---|---|---|---|---|
| order | completed | changes_proposed, awaiting_payment, cancellation_requested | requested | awaiting_aggregation, confirmed | expired | cancelled, rejected |
| payment (order) | paid | pending, partially_refunded | — | — | unpaid | refunded |
| delivery | delivered | delivery_attempted | scheduled, ready_for_pickup | picked_up, in_transit | not_scheduled | delivery_exception |
| acceptance | accepted, auto_accepted | pending | — | — | not_applicable | complained |
| listing | live | pending_approval, changes_requested | draft | — | paused, archived | rejected, removed |
| application | approved | correction_requested | pending | — | — | rejected |
| payment txn | succeeded | pending | initiated | — | cancelled | failed |
| refund | processed | requested | approved | — | — | failed |
| complaint | resolved | open | farmer_responded | — | — | — |
| payout | paid | pending | — | processing | — | failed, reversed |
| shipment | delivered | delivery_attempted | scheduled | picked_up, in_transit | — | delivery_exception |
| delivery run | completed | — | planned | dispatched | — | cancelled |
| AI check | match | uncertain | pending | — | — | mismatch, failed |
| demand / offer | open, active | locked | — | — | expired, closed, withdrawn | removed |
| report, support | action_taken, resolved | open, waiting_on_user | under_review, in_progress | — | dismissed, closed | — |
| account | active | pending_email_verification | — | — | deactivated | suspended, banned |

Every label comes from `i18n` (`status.<kind>.<value>`).

## 8. Navigation

- **Buyer, farmer, general user** (`AppLayout`): top bar (logo, `NotificationBell`, `LanguageSwitch`, `ThemeToggle`, avatar menu);
  bottom tab bar on mobile, left sidebar from `lg`.
  - Buyer tabs: Home, Browse, Orders, Chats, Account (Demand requests in the avatar menu and on Home).
  - Farmer tabs: Home, Listings, Orders, Chats, Account (Demand board and Payouts in the avatar menu and on Home).
  - General user tabs: Home, Browse, Apply, Account.
- **Admin and logistics** (`StaffLayout`): shadcn `sidebar`, collapsible, grouped; top bar has `LanguageSwitch` and `ThemeToggle`; items hidden when the staff member
  lacks the permission. Mobile: sidebar in a sheet.

## 9. Writing

- Short sentences, everyday words. Bengali first; English the same meaning, not a word-for-word copy.
- Buttons say the action: "অর্ডার গ্রহণ করুন" / "Accept order", not "Submit".
- Errors say what to do next: "ইন্টারনেট সংযোগ নেই। আবার চেষ্টা করুন।" / "No internet connection. Try again."
- Money actions say the amount in the confirm dialog.

## 10. Accessibility and performance

- Light and dark themes both meet 4.5:1 for text, buttons and badges (section 1).
- Focus ring always visible (`ring-2 ring-ring`). Every input has a label. Dialogs trap focus (Radix does).
- Colour is never the only signal: badges have text, errors have an icon and text.
- Images: `loading="lazy"`, fixed aspect ratio (listing cards 4:3) to avoid layout jumps, Cloudinary sizes from the
  server URLs.
- Routes are lazy-loaded per module (`React.lazy`). Admin and logistics code never loads for buyers and farmers.
