# YeahBuddy Frontend System Reference

> Source of truth cô đọng cho frontend `fitness-app`. Audit theo code ngày 2026-08-18. Nếu tài liệu lệch code đang chạy, cập nhật tài liệu trong cùng thay đổi.

## Mục lục

1. [Tổng quan](#1-tổng-quan)
2. [Kiến trúc runtime](#2-kiến-trúc-runtime)
3. [Routes và rendering strategy](#3-routes-và-rendering-strategy)
4. [Data flow và state](#4-data-flow-và-state)
5. [Cấu trúc component](#5-cấu-trúc-component)
6. [Design system](#6-design-system)
7. [Theme và liquid glass](#7-theme-và-liquid-glass)
8. [Responsive và mobile](#8-responsive-và-mobile)
9. [Navigation theo role](#9-navigation-theo-role)
10. [i18n, accessibility và PWA](#10-i18n-accessibility-và-pwa)
11. [Muscle map](#11-muscle-map)
12. [Coding và testing conventions](#12-coding-và-testing-conventions)
13. [Yêu cầu → nơi chịu trách nhiệm](#13-yêu-cầu--nơi-chịu-trách-nhiệm)
14. [Checklist thay đổi frontend](#14-checklist-thay-đổi-frontend)

## 1. Tổng quan

### Stack thực tế

| Lớp | Công nghệ |
|---|---|
| Framework | Next.js `16.3.5`, App Router, React `19.2.0` |
| Ngôn ngữ | TypeScript 5, `strict`, alias `@/*` |
| Styling | Tailwind CSS `4.1.9`, CSS variables trong `app/globals.css` |
| UI primitives | shadcn/ui style `new-york`, Radix UI |
| Icons | `lucide-react` |
| Charts | Recharts `2.15.4` |
| Date | date-fns `4.1.0` |
| Class composition | `clsx` + `tailwind-merge` qua `cn()` |
| Auth | Supabase Auth, SSR cookie session qua `@supabase/ssr` |
| Visual material | CSS/SVG liquid glass |
| Test | Vitest 4 + jsdom + Testing Library |
| Ảnh chia sẻ | `html-to-image` `1.11.13` + Web Share API level 2 |
| Client server-state | TanStack Query 5, hooks trong `lib/queries/` |
| PWA/observability | manifest, Vercel Analytics/Speed Insights trên Vercel; GA4 khi có `NEXT_PUBLIC_GA_MEASUREMENT_ID` |

Không có `react-hook-form` hoặc `zod` trong dependency hiện tại. Form phức tạp đang dùng controlled state và validation thủ công; đừng giả định RHF/Zod đã được cài.

### Nguyên tắc hệ thống

- Server Component mặc định; Client Component chỉ ở ranh giới tương tác.
- SSR chịu trách nhiệm auth/role và initial fetch.
- Client gọi Express qua `/backend/*`; server gọi API origin trực tiếp.
- Styling dựa trên semantic tokens, hỗ trợ Light/Dark/System và sáu YeahBuddy palette cùng một markup.
- Mobile-first; desktop dùng sidebar, mobile dùng floating bottom nav.
- Ba role: `trainee`, `coach`, `admin`.

## 2. Kiến trúc runtime

```text
app/layout.tsx
├─ pre-paint theme + liquid-glass capability probe
├─ Geist / Geist Mono
├─ SVG liquid-glass filters
└─ route tree
   ├─ app/page.tsx                     landing/auth entry
   ├─ app/(shell)/layout.tsx            authenticated application shell
   │  └─ AppProviders
   │     ├─ QueryProvider              outermost, browser singleton
   │     ├─ ThemeProvider
   │     ├─ LocaleProvider
   │     └─ AuthProvider
   │        ├─ SidebarClient            desktop, md+
   │        ├─ ShellHeader              shared mobile brand/account header + bottom nav + More sheet
   │        ├─ ShellMain                <main>; mobile top offset for the AI bubble
   │        ├─ route content
   │        ├─ AIChatPanel              shared /chat for trainee and coach
   │        └─ ResumeWorkoutCard        trainee only
   ├─ app/workout/*                     focused workout flow
   ├─ app/reset-password/*              public auth flow
   └─ app/dev/*                         isolated component previews
```

### Root layout

- `app/layout.tsx`: metadata, fonts, viewport, PWA metadata integration. Không có iOS splash (apple-touch-startup-image).
- Script chạy trước paint đọc `yeahbuddy-theme`, đặt `.dark`, `color-scheme` và `theme-color` để tránh flash.
- Liquid-glass capability probe chỉ bật SVG refraction nâng cao trên Chromium phù hợp.
- `LiquidGlassFilters` cung cấp filter IDs dùng bởi CSS.

### Authenticated shell

- `app/(shell)/layout.tsx` gọi `requireAppUser()` trước render.
- Provider order cố định: Query → Theme → Locale → Auth.
- `main` có mobile bottom padding tính cả safe area; desktop giảm padding.
- Desktop sidebar lazy client-only qua `SidebarClient` để giảm SSR/hydration coupling.

## 3. Routes và rendering strategy

| Route/nhóm | Strategy hiện tại | UI owner chính |
|---|---|---|
| `/` | SSR landing; `?lang=vi/en` ưu tiên hơn cookie; redirect theo session/role | `components/landing/landing-page.tsx` |
| `/privacy-policy`, `/terms-of-service` | Public SSR, không yêu cầu auth; locale cookie hoặc `?lang=vi/en` | `components/legal/legal-page.tsx`, `lib/i18n/messages/legal.ts` |
| `/(shell)` | SSR auth shell | `app/(shell)/layout.tsx` |
| `/dashboard` | SSR + Suspense streaming | `components/dashboard/*` |
| `/workout` | Server role guard → client cache-first; dùng chung workout collection | `components/workout/routines-workout-board.tsx` |
| `/exercises` | SSR trainee role guard → client cache-first; public exercise catalogue, shared read-only library | `components/exercises/trainee-exercise-library-client.tsx`, `components/admin/admin-exercises-panel.tsx` |
| `/schedule` | Server role guard → client cache-first; dùng chung workout collection | `components/schedule/weekly-calendar.tsx` |
| `/meals` | Server role guard → client cache-first theo ngày + food catalogue | `components/meals/meals-client.tsx` |
| `/progress` | SSR parallel fetch → client feature/charts | `components/progress/progress-client.tsx` |
| `/trackweight` | route wrapper → lazy client tracker | `components/progress/weight-tracking-*` |
| `/profile` | SSR session/profile fetch → client form | `components/profile-client.tsx` |
| `/coach` | SSR guard + Suspense-streamed dashboard | `app/(shell)/coach/page.tsx` |
| `/coach/trainees` | SSR shell → TanStack client cache/fetch | `components/coach/trainee-hub/trainee-roster.tsx` |
| `/coach/trainees/[id]` | SSR guard/fetch → client detail | `components/coach/trainee-detail-client.tsx` |
| `/coach/programs` | SSR shell → TanStack client cache/fetch; exercise catalogue lazy on demand | `components/coach/programs-board.tsx` |
| `/coach/programs/new`, `/coach/programs/[id]` | SSR shell/guard → lazy client editor + parallel cache-first queries | `components/coach/program-editor.tsx` |
| `/coach/exercises` | SSR shell → TanStack client cache/fetch | `components/coach/exercise-library-client.tsx` |
| `/coach/find` | trainee SSR fetch → client search | `components/coach/find-coach-client.tsx` |
| `/admin` | SSR admin guard → client console | `components/admin/admin-console.tsx` |
| `/workout/[id]/start` | CSR focused session/logger | `app/workout/[id]/start/page.tsx` |
| `/workout/ai-generate` | CSR generator | `app/workout/ai-generate/page.tsx` |
| `/workout/templates` | SSR trainee fetch (seed lỗi → client tự fetch) → client picker; giáo án mẫu admin đăng, nhóm theo `difficulty`, "Dùng" clone thành program riêng của trainee. Thẻ ít chữ (tên, chip, dải ngày tập); mô tả và bài tập nằm trong dialog "Chi tiết" (dùng lại `WorkoutPlanPreview`). Nút "Gợi ý cho tôi" mở quiz 3 câu (dùng `SingleChoice` của form AI), logic ở `lib/fitness/template-recommendation.ts` | `components/workout/program-templates-browser.tsx` |
| `/forgot-password` | Public SSR 3-step OTP recovery (`request` → 6-digit `InputOTP` → new password); `?lang=vi/en` + `?identifier=...` | `components/auth/forgot-password-form.tsx` |
| `/reset-password` | CSR auth recovery | `app/reset-password/page.tsx` |
| `/dev/muscle-map` | CSR isolated preview | `app/dev/muscle-map/page.tsx` |
| `/dev/design-system` | CSR visual contract lab, không cần session | `app/dev/design-system/page.tsx` |
| `/chat` | SSR guard trainee/coach → shared trainee chat UI with Q&A and Agent tabs | `components/ai/chat-bubble.tsx`, `components/ai/agent-workspace.tsx` |
| `/agent` | Compatibility redirect to `/chat?mode=agent` | `app/(shell)/agent/page.tsx` |

Route-specific `layout.tsx` files enforce role early bằng `requireAppUser({ role })`. Page cần access token dùng `requireAppSession()`.

- `/coach/programs` dùng `ProgramsBoard` cho tìm kiếm, lọc, sắp xếp và menu tạo. `ProgramViewerDialog` hiển thị theo tuần, `AssignClientsDialog` xác nhận trước khi thay người nhận hoặc gỡ từng học viên khỏi giáo án cũ.
- `ProgramEditor` dùng chung bốn bước thông tin, lịch tập, bài tập và xem lại. Tạo mới bắt đầu ở thông tin, chỉnh sửa mở lịch tập. Giữ mã trình độ trong dữ liệu và chỉ dịch nhãn. Không hiển thị lời mời cài PWA khi đang quản lý giáo án.
- `/coach/programs/[id]?adjustTrainee=...` mở `ProgramEditorLazy` dạng modal qua `closeHref`, dùng cùng portal/layout với editor trong Programs board. Đóng, hủy hoặc lưu thành công quay về trang học viên; URL không có `adjustTrainee` giữ editor trong trang.
- Trainee hub: danh sách ở cột trái bám khi cuộn trên desktop (`lg`), có nút thu gọn/mở rộng khi đang xem học viên. Thu gọn thành dải avatar 72px, vẫn chọn được học viên; hover/focus icon Users ở đầu hiện nút mở, chỉ bấm mới mở. Giữ roster mounted để bảo toàn tìm kiếm và bộ lọc, lưu trạng thái sau reload; mobile giữ luồng danh sách/chi tiết riêng.
- `ShellMain` dùng `overflow-clip` tại `/coach/trainees` và các route con để sticky roster/tabs bám document scroll; không tạo scroll container `overflow-auto` không giới hạn chiều cao tại đây.
- Trang chi tiết học viên truyền `headerFacts` từ SSR vào `CoachTraineeDetailClient`; header học viên + thanh 5 tab (`Overview`, `Progress`, `Nutrition`, `Workout logs`, `AI`) nằm trong một sticky wrapper và tự thu gọn thành một hàng mảnh khi cuộn trên desktop (`md+`). Nút `Assign program` mở Dialog từ mọi tab; Overview giữ cockpit hành động gọn (cảnh báo thu gọn khi trống, KPI, Today Status, Program thống nhất, Recent Activity, Body Metrics kèm TB 7 ngày/mục tiêu, Coach Notes) còn biểu đồ Strength/Volume/Readiness/Compliance/Consistency nằm ở tab `Progress`. Layout `/coach/trainees` giữ một `TraineeRoster` trên cả hai màn hình. Danh sách chiếm toàn chiều rộng ở trang chính, chuyển thành cột bên khi mở hồ sơ trên desktop và giữ các bộ lọc khi quay lại.
- Tab `Workout logs` có hai chế độ `Theo tuần | Theo program`. Báo cáo program (`components/coach/program-report-panel.tsx`) và sheet Excel `Program Summary` chỉ hiển thị số từ `useCoachProgramReport`; không tự cộng lại ở client.
- Tab `Nutrition` mở đầu bằng `NutritionTrackingPanel` (`components/coach/nutrition/`): giai đoạn đang chạy, bảng tuần kèm nhận xét và ghi chú, lịch sử mục tiêu. Dữ liệu lấy qua `lib/queries/coach-nutrition.ts`; số theo tuần do API tính. Form dùng `NutritionSheet`, gắn vào `body` vì trang nằm trong `@container`. Nhận xét và ghi chú tuần không bao giờ hiện cho học viên.

### Streaming/loading

- Dùng `Suspense` quanh phần fetch chậm, không quanh toàn shell.
- Route có `loading.tsx` dùng skeleton/shared `PageLoadingState`.
- Skeleton phải gần kích thước layout thật để tránh CLS.
- Hai boundary khởi động (`app/loading.tsx`, `app/(shell)/loading.tsx`) dùng `AppSplash` — chỉ wordmark tĩnh, **không** progress bar. Splash lấy màu từ theme (`bg-background`) vì nó bàn giao thẳng sang app không có transition; canvas tối cố định sẽ nháy trên theme sáng.
- `.page-loading-bar` chỉ còn dùng trong skeleton cấp route (`PageLoadingState`, `WorkoutSessionLoadingState`), không dùng cho cold start.

## 4. Data flow và state

### Server → backend

- `getApiBaseUrl()` trả `API_URL_INTERNAL`, fallback `NEXT_PUBLIC_API_URL`, cuối cùng `http://localhost:4000`.
- Server Component lấy access token từ `requireAppSession()` và gọi helper trong `lib/fitness/api.ts`, `lib/admin/api.ts`, `lib/auth/api.ts`.
- Fetch độc lập phải chạy `Promise.all()`.
- Initial data typed được truyền vào client component; không fetch lại ngay sau hydration nếu không cần.

### Browser → backend

- Browser dùng base `/backend`.
- `next.config.mjs` rewrite `/backend/:path*` sang Express origin (`NEXT_PUBLIC_API_URL`, mặc định port 4000).
- Query/mutation lấy token mới trong callback bằng `requireAccessToken()`, không key theo token.
- Browser server-state do TanStack Query cache; Next `revalidate` chỉ áp dụng server fetch.
- Tái sử dụng API helper hiện có, không rải `fetch()` trực tiếp trong component.
- AI Agent dùng helpers trong `lib/fitness/api.ts`, user-scoped TanStack keys `agent`, authenticated fetch streaming cho SSE (có Authorization), polling fallback và abort khi unmount. Trang `/chat` dùng chung trainee chat UI cho trainee/coach, với actions/suggestions theo role; tab Agent dùng chung `AgentWorkspace` và `/agent` redirect `/chat?mode=agent`; chat/bản nháp cũ vẫn giữ riêng luồng acceptance. Copy agent nằm ở `lib/i18n/messages/agent.ts`. Xem `docs/ai-agent-phases-2-4.md` cho migration, worker flags và phạm vi ghi dữ liệu.
- TanStack Query Devtools mặc định tắt kể cả local development; chỉ bật khi cần debug bằng `NEXT_PUBLIC_ENABLE_QUERY_DEVTOOLS=true` rồi restart frontend.

### State boundaries

| State | Owner |
|---|---|
| Theme | `ThemeProvider`, localStorage `yeahbuddy-theme` |
| Locale | `LocaleProvider`, cookie `yeahbuddy-locale` |
| Auth session/profile | `AuthProvider`, Supabase browser client |
| Client server-state | `lib/queries/*`, QueryClient singleton phía browser, client riêng phía server |
| Route/filter state | URL/search params khi cần share/back-forward |
| Feature interaction | client component gần nhất |
| Long workout session | `lib/workout/session-storage.ts` + focused workout page |

Không có global Redux/Zustand store. Không thêm global store nếu state chỉ thuộc một feature.

### Query cache (migration 2026-09-12)

- Key riêng tư gắn `profile.id` qua `useUserQuery`/`userQueryKey`; logout và đổi tài khoản gọi `clear()`.
- Seed SSR dùng `initialData`, lỗi seed `null` đổi thành `undefined`; không dehydrate dữ liệu `Date`.
- Mặc định: stale 30 giây, GC 5 phút, không retry 4xx, tối đa 2 retry khác; focus không refetch.
- Exercises/foods stale 30 phút; coach programs/profile 5 phút; dữ liệu biến động 30 giây.
- Trainee shell idle-prefetch workout collection, nutrition hôm nay và food catalogue. `/schedule` và `/workout` đọc cùng key nên chỉ cần một request; `/meals` mở từ cache nếu prefetch đã hoàn tất.
- Session đang tập dùng staleTime `"static"`, tắt refetch mount/focus/reconnect; draft và localStorage vẫn thuộc UI.
- Mutation invalidate theo domain; meals writeback theo ngày lúc bắt đầu mutation. Không dùng cờ sessionStorage dashboard-refresh.
- Pull-to-refresh invalidate cache; `router.refresh()` chỉ giữ cho thay đổi locale cần render lại server.
- Seed nhiều query cùng lúc: server page lấy dữ liệu song song (`Promise.all`, seed lỗi → `undefined`) rồi truyền qua props. Client component cha gọi hook với `initialData` trước khi render con; nếu cha không cần tự fetch thì dùng `enabled: false` (observer chỉ gieo seed). TanStack vẫn áp `initialData` cho query đã được observer khác tạo mà chưa có data.
- Component nằm ngoài Suspense (vd. `DashboardGreeting`) chỉ observe key đã seed (`enabled: false`), không tự fetch để khỏi đua với seed.
- Dashboard seed `/api/dashboard` và `volume-recovery`; `analytics` chỉ đọc ở server cho chuỗi tuần. Progress chỉ seed dữ liệu của tab đang mở; đổi tab dùng `window.history.pushState` (shallow), không gọi lại server. Phạm vi ngày dùng chung ở `lib/fitness/progress-ranges.ts` để key seed khớp key client.
- Số liệu theo biến thể bài tập mở trong dialog từ logger, log review và program builder. Placeholder của builder tham chiếu mức tạ cao nhất trong lịch sử.
- Progress có 3 tab: `overview` (Tuần này, Cơ thể, 90 ngày qua), `history` (chế độ Tháng/Năm, calendar hoặc heatmap, gần đây, nhóm cơ đã tập, export), `volume` (nhãn "Recovery": readiness + tín hiệu check-in, insight, xu hướng, volume nhóm cơ). `?tab=year` mở History ở chế độ Năm, `?tab=prs` mở Overview. Khoảng 90 ngày ghim về nửa đêm UTC (`progressAnalyticsRange`).
- Xem `docs/tanstack-query-migration.md` cho phạm vi, invalidation và giới hạn kiểm chứng.

## 5. Cấu trúc component

| Thư mục | Trách nhiệm |
|---|---|
| `components/ui` | Primitive dùng chung: button, input, input-otp (`input-otp`), dialog, bottom sheet, select, tabs, glass filters |
| `components/providers` | Theme, locale, auth và provider composition |
| `components/layout` | Sidebar, mobile nav, account menu, splash/loading shell, theme/language controls |
| `components/dashboard` | Màn "hôm nay làm gì": việc cần làm, buổi tập, sẵn sàng + calo, tiến độ tuần, nhận xét của coach |
| `components/workout` | Routine board/builder, session resume, logs/export |
| `components/schedule` | Weekly calendar và schedule dialogs |
| `components/progress` | Charts, progress calendar, muscle areas, weight tracking |
| `components/share` | Thẻ thống kê xuất ra PNG và sheet chia sẻ lên mạng xã hội |
| `components/meals` | Meal and food tracking experience |
| `components/coach` | Coach dashboards, trainee/program/exercise workflows |
| `components/admin` | Admin console and exercise governance |
| `components/ai` | AI chat/generator UI and structured preview cards |
| `components/body` | Anatomical SVG renderer only |
| `components/auth` | Login/register/recovery modal flows |
| `lib/fitness` | Typed API, domain mapping, muscle profiles, date ranges |
| `lib/share` | Builder dữ liệu thẻ (thuần) và lớp render PNG/share của trình duyệt |
| `lib/i18n/messages` | Copy theo domain, đủ `en` và `vi` |

### Primitive conventions

- Import từ `@/components/ui/*`; không dùng raw Radix trong feature nếu primitive đã tồn tại.
- Dùng `Button` variants: `default`, `destructive`, `outline`, `secondary`, `soft`, `ghost`, `link`. `soft` là accent nhẹ cho hành động đứng cạnh một hành động mạnh hơn; không tự ghép `bg-primary-soft text-primary` lên Button.
- Primitive tự lo vùng chạm qua `pointer-coarse:*` (item của select/dropdown, tabs, nút đóng dialog/toast 44px; chip 40px); call site không cần thêm chiều cao cho mobile.
- `DialogContent` tự giới hạn chiều cao theo `100dvh` trừ safe area và tự cuộn. Dialog có header/footer cố định thì đặt `overflow-hidden` và cuộn phần thân.
- Primitive trong `components/ui` cần ngôn ngữ thì dùng `useOptionalLocale()` (`providers/locale-context.ts`), vì phải render được khi không có provider.
- Dialog dùng Radix `DialogContent` và tự nhận `glass-surface`.
- Sheet đáy trên mobile / dialog canh giữa từ `sm` dùng `BottomSheet` (`components/ui/bottom-sheet.tsx`)
  cùng `BottomSheetHeader/Body/Footer`. Primitive lo sẵn dvh sizing, safe-area đáy, Escape và scroll lock —
  không hand-roll `fixed inset-0` mới. Variant `floating` (overlay ôm inset) và `flush` (sheet chạm mép đáy);
  variant set `--sheet-safe-bottom` nên không call site nào lặp lại `env(safe-area-inset-bottom)`.
  Sheet lồng sheet được hỗ trợ: scroll lock đếm tham chiếu, còn Escape chỉ đóng sheet trên cùng
  (stack `openSheets` theo thứ tự mount, bỏ qua khi `event.defaultPrevented` để interop với Radix).
  Cần focus trap thì dùng `ui/dialog` (Radix) thay vì mở rộng primitive này.
- Dùng `data-slot` cho styling/test ổn định.
- Dùng `cn()` từ `lib/utils.ts` cho conditional classes.
- Settings dùng `SettingsSection` với disclosure tối thiểu 44px, spacing 8–12px; `descriptionWhenClosed={false}` giữ mô tả phụ trong trạng thái mở, còn liên hệ hồ sơ luôn hiện. Form phản hồi dùng nút đính kèm ảnh song ngữ thay nhãn file picker của browser, vẫn giữ input có label và validation PNG/JPEG/WebP 1 MB.

## 6. Design system

### Typography

| Vai trò | Font/pattern |
|---|---|
| UI và headings | Geist, weights 400–700, `font-sans` |
| Số liệu, timer, metadata | Geist Mono, weights 400–600, `font-mono` |
| Micro label | `.label-micro`: Mono 11px, 500, uppercase, tracking `0.08em` |

Heading feature thường dùng 26–36px, weight 600, tracking âm nhẹ. Body dùng semantic `text-foreground`; metadata dùng `text-muted-foreground`.

### Light SaaS editorial + YeahBuddy palettes + Kinetic Glass dark

Nguyên tắc nền tảng: **Color is a role, not decoration**. Component chỉ chọn vai trò (`primary`, `surface`, `success-text`), không tự chọn hue. Mỗi palette đổi token ở root; component không cần biết tên theme.

- Light theme dùng hướng clean SaaS editorial: nền off-white phẳng, surface/card trắng opaque, line mảnh, shadow rất nhẹ và accent cobalt.
- Sáu palette thương hiệu: Performance Green, Electric Blue, Volt Lime, Iron Orange, Black + Volt và Crimson Performance; chọn trực tiếp trong `ThemeToggle`.
- Dark theme giữ Kinetic Glass/liquid-glass: translucent surface, backdrop blur/refraction, rim highlight và shadow sâu.
- Shared class `.glass-*` vẫn được dùng trong markup; năm palette sáng đi qua `:root:not(.dark)`, Black + Volt đi cùng `.dark` để dùng dark material.

### Light palette (`:root`)

| Token | Giá trị | Dùng cho |
|---|---|---|
| `--brand-primary` | `#1349ec` | Primary action/accent |
| `--brand-primary-hover` | `#0f3bcc` | Primary hover |
| `--brand-primary-press` | `#0a2fb3` | Primary pressed |
| `--brand-primary-soft` | `#dfe7ff` | Active/soft accent |
| `--brand-secondary` | `#22c55e` | Success |
| `--brand-accent` | `#3b82f6` | Info/chart |
| `--ink-0` | `#e8ecf3` | Canvas/background, `--page-backdrop`, `theme-color` |
| `--ink-50` | `#ffffff` | Card/raised surface |
| `--surface-subtle` | `#eef3fb` | Recessed/quiet surface and muted fills |
| `--surface-hover` | `#e8eef7` | Surface hover |
| `--ink-100` | `#dde3ec` | Border subtle |
| `--ink-150` | `#d8dde6` | Border/input default |
| `--ink-200` | `#c8cfda` | Border strong/disabled |
| `--ink-400` | `#6b6b6b` | Muted text |
| `--ink-600` | `#525252` | Secondary text |
| `--ink-800` | `#171717` | Foreground |
| `--ink-900` | `#0a0a0a` | Strong display |
| `--ok`, `--ok-text`, `--ok-soft` | `#22c55e`, `#166534`, `#dcfce7` | Success solid/text/soft |
| `--warn`, `--warn-text`, `--warn-soft` | `#f59e0b`, `#92400e`, `#fef3c7` | Warning solid/text/soft |
| `--info-token`, `--info-token-text`, `--info-token-soft` | `#3b82f6`, `#1e40af`, `#dbeafe` | Info solid/text/soft |
| `--danger`, `--danger-text`, `--danger-soft` | `#dc2626`, `#b91c1c`, `#fee2e2` | Destructive solid/text/soft |

### YeahBuddy palette collection

| Theme/class | Primary | Primary Dark | Accent | Surface | Background | Text |
|---|---:|---:|---:|---:|---:|---:|
| `.performance-green` | `#07703a` | `#055c30` | `#16a05d` | `#ffffff` | `#e6efe9` | `#101828` |
| `.electric-blue` | `#1f4ff0` | `#173cc8` | `#0ea5e9` | `#ffffff` | `#e5ebfa` | `#101828` |
| `.volt-lime` | `#3f6f0d` | derived | `#a3e635` | `#ffffff` | `#eaf0e4` | `#172012` |
| `.iron-orange` | `#f97316` | `#b83c08` | `#ffb020` | `#fff7ed` | `#f2ece6` | `#171717` |
| `.black-volt` | `#b6f23a` | `#8bc926` | `#c7ff32` | `#171a18` | `#0d0f0e` | `#f7f9f7` |
| `.crimson-performance` | `#e11d5a` | `#b0124a` | `#ffb703` | `#ffffff` | `#f4eaec` | `#111827` |

Các màu brand quá sáng (Volt Lime, Iron Orange, Crimson Performance) giữ nguyên cho chart/highlight; `--primary` tương tác dùng trạng thái tối hơn để đạt WCAG AA. Volt Lime dùng card trắng `#ffffff` và soft green surface `#f0f7e7`, primary soft `#e0f3c4`. Iron Orange dùng card trắng `#ffffff`, primary soft `#ffe6d5`, border `#e4dcd4`, secondary text `#5f6673`, success `#16a05d` và danger `#dc2626`; gradient định hướng là primary `#f97316 → #ea580c`, energy `#f97316 → #ffb020`, soft `#fff7ed → #f2ece6`. Black + Volt dùng sidebar `#101311`, card elevated `#1d211e`, soft surface `#242824`, border `#2b302c`, secondary text `#a5ada7`; `#707872` chỉ dành cho disabled/non-essential metadata. Giá trị lưu cũ `sport` migrate sang `electric-blue`.

Quy tắc chung cho mọi palette (có test trong `color-contrast.test.ts`):

- Palette sáng: card trắng trên canvas nhuốm nhẹ hue của theme. Không tô card bằng `--primary-soft`: icon chip và nút nhạt trên card sẽ biến mất.
- `--primary` phải khác rõ `--destructive-text` và `--info`. Crimson nghiêng raspberry còn danger nghiêng đỏ cam; Iron Orange dùng danger nghiêng hồng.
- `chart-1..5` cách nhau ít nhất 10 (OKLab ×100) và đạt 3:1 trên card. Palette có primary trùng hue với một slot thì đổi slot đó sang `#0369a1`.

Light page backdrop là off-white rất nhẹ, gần phẳng; hierarchy đến từ border, spacing, surface trắng và cobalt accent thay vì blur/glass.

### Dark palette (`.dark`)

| Token | Giá trị | Dùng cho |
|---|---|---|
| `--brand-primary` | `#8facff` | Cobalt primary trên glass tối |
| `--brand-primary-hover` | `#afc2ff` | Primary hover |
| `--brand-primary-press` | `#7596ff` | Primary pressed |
| `--brand-primary-soft` | `rgb(143 172 255 / 16%)` | Active/soft accent |
| `--brand-secondary` | `#5ee0a0` | Success |
| `--brand-accent` | `#89c8ff` | Info |
| `--ink-0` | `#080a0f` | Background |
| `--ink-50` | `rgb(20 24 33 / 78%)` | Raised glass |
| `--surface-subtle` | `rgb(255 255 255 / 5%)` | Recessed/quiet surface and muted fills |
| `--surface-hover` | `rgb(255 255 255 / 11%)` | Surface hover |
| `--ink-100`, `--ink-150`, `--ink-200` | white `10%`, `14%`, `20%` | Border subtle/default/strong |
| `--ink-400` | `#aeb4bf` | Muted text |
| `--ink-600` | `#d0d4dc` | Secondary text |
| `--ink-800` | `#f2f4f8` | Foreground |
| `--ink-900` | `#ffffff` | Strong display |
| `--ok`, `--ok-text`, `--ok-soft` | `#5ee0a0`, `#86efac`, `#052e24` | Success solid/text/soft |
| `--warn`, `--warn-text`, `--warn-soft` | `#fbbf24`, `#fde68a`, `#713f12` | Warning solid/text/soft |
| `--info-token`, `--info-token-text`, `--info-token-soft` | `#89c8ff`, `#bfdbfe`, `#0b2a4a` | Info solid/text/soft |
| `--danger`, `--danger-text`, `--danger-soft` | `#fb7185`, `#fda4af`, `#4c0519` | Destructive solid/text/soft |

Dark backdrop dùng radial cobalt `20%` + green `10%` trên gradient `#10131b → #080a0f → #0b1013`; không dùng solid black hoặc radial đỏ cục bộ.

### Chart palette

| Slot | Light | Dark |
|---|---|---|
| `chart-1` | `#1349ec` | `#8facff` |
| `chart-2` | `#15803d` | `#5ee0a0` |
| `chart-3` | `#b45309` | `#fbbf24` |
| `chart-4` | `#7c3aed` | `#d8a4ff` |
| `chart-5` | `#be185d` | `#fda4af` |

### Semantic token rule

Trong JSX chỉ ưu tiên:

- `bg-background`, `bg-card`, `bg-muted`, `bg-primary`, `bg-primary-soft`;
- `bg-surface-subtle` and `bg-surface-hover` for recessed and hover surfaces;
- `text-foreground`, `text-muted-foreground`, `text-primary`;
- `border-border`, `border-input`, `ring-ring`;
- trạng thái dạng chữ: `text-success-text`, `text-warning-text`, `text-info-text`, `text-destructive-text`;
- trạng thái dạng nền: `bg-success`, `bg-warning`, `bg-info`, `bg-destructive`; nền nhẹ dùng hậu tố `-soft`;
- nội dung trên solid status dùng `*-foreground`, ví dụ `bg-success text-success-foreground`;
- context đặc thù đã có contract: `overlay`, `inverse-*`, `export-*`, `share-*`, `chart-*`.

Không dùng `bg-white`, `text-black`, Tailwind hue thô, hex/rgb/hsl hoặc `dark:*` để mô phỏng semantic token đã có. Literal chỉ hợp lệ trong `globals.css`, artwork giải phẫu, filter kỹ thuật hoặc brand asset đã được allowlist. `npm run lint:colors` thực thi contract này và chạy trong CI.

### Share card contract (`--share-*`)

Thẻ thống kê rời khỏi app dưới dạng PNG và được xem trên Instagram/Facebook/Zalo, nên nó giữ **một palette cố định cho mọi theme**: `--share-*` chỉ khai báo trong `:root`, không override ở `.dark` hay palette nào. Ảnh người dùng đăng không được đổi màu chỉ vì hôm đó họ bật Iron Orange.

- Card render ở kích thước pixel thật (1080×1080 hoặc 1080×1920); type scale dùng px tuyệt đối qua inline style, màu vẫn đi qua token `bg-share-*` / `text-share-*`.
- Preview thu nhỏ bằng `transform: scale()` trên **ancestor**; node được serialize phải giữ nguyên box 1080px.
- `html-to-image` serialize qua SVG `foreignObject`: không dùng `backdrop-filter`, SVG filter hay glass layer bên trong card — chỉ fill phẳng, border và gradient.
- Contrast của cặp `--share-*` được kiểm tra trong `lib/design-system/color-contrast.test.ts`, composite trên `--share-canvas` thay vì `--background`.

### Contrast contract

- Text thường phải đạt WCAG AA `4.5:1`; UI/icon lớn tối thiểu `3:1`.
- Status text luôn ghép với status soft tương ứng, không dùng solid hue làm chữ trên canvas.
- `lib/design-system/color-contrast.test.ts` đọc trực tiếp token từ `globals.css` và kiểm tra cặp foreground/background của mọi theme.
- `/dev/design-system` là nơi visual QA palette, controls, statuses và muscle map trước khi rollout component mới.

### Radius, surface và spacing

- Base radius token: `1rem` (16px).
- Form/control primitive thường `rounded-md`.
- Feature cards thường 18–24px; glass card chuẩn 20px.
- Page container phổ biến: `mx-auto w-full max-w-6xl px-4 py-6 md:px-6`.
- Calendar max width 1100px; focused workout max width 2xl; mobile floating controls max width 390px.
- Card spacing phổ biến 16–24px; dense list 8–12px.

## 7. Theme và liquid glass

### Theme lifecycle

- Modes: `light`, sáu palette IDs, `dark`, `system`; default `light` cho trình duyệt chưa lưu lựa chọn. Theme đã lưu (kể cả light/system) được giữ nguyên.
- `ThemeProvider` đặt class palette tương ứng; Black + Volt đặt thêm `.dark`. Provider đồng bộ `color-scheme`, meta `theme-color` và `resolvedTheme`; `system` chỉ resolve về light/dark.
- Giá trị `yeahbuddy-theme` cũ (`glass`, `midnight`) migrate về `dark`; `sport` migrate sang `electric-blue` ở cả provider lẫn pre-paint script.
- Root pre-paint script trong `app/layout.tsx` phải luôn ra **cùng kết quả** với `applyThemeToDocument()`: cùng class, cùng `color-scheme`, cùng `theme-color`. Lệch là flash khi reload.
- `BrandLogo` giữ artwork YB và màu xanh dương gốc xuyên theme; không áp filter đổi màu logo.
- Thêm theme color literal mới phải allowlist trong `scripts/check-ui-colors.mjs` và thêm case vào `lib/design-system/color-contrast.test.ts`.
- Landing `/` truyền `initialTheme="light"` khi chưa đăng nhập. Phần marketing dùng nền navy và token riêng trong phạm vi `.shell` của CSS Module. Hộp thoại xác thực vẫn dùng theme của provider.
- `/` cũng là `start_url` của PWA và với user đã đăng nhập là bước redirect; không override theme theo route để tránh splash khác màu trước app. Pre-paint khôi phục preference trước paint. Splash lấy màu từ `bg-background`.
- Landing owner: `components/landing/landing-page.tsx`, CSS cục bộ `landing-page.module.css`, copy song ngữ `lib/i18n/messages/landing.ts`. Preview dùng dữ liệu minh họa được gắn nhãn, CTA dùng auth modal qua query param.
- Phễu đăng ký miễn phí: `lib/analytics/registration.ts` gửi sự kiện mở/gửi/lỗi biểu mẫu và `sign_up` sau khi API tạo tài khoản thành công. GA4 dùng measurement ID công khai, Vercel Analytics nhận custom events trên Vercel; không gửi thông tin cá nhân. Đăng ký email chỉ cần tên, email, mật khẩu; username và điện thoại có thể bổ sung sau.
- Khi effect/canvas phụ thuộc theme, dùng `resolvedTheme`, không dùng raw `theme` vì mode `system` có thể đổi.

### Glass/editorial layers

| Layer | Cơ chế |
|---|---|
| Light fallback | Opaque `var(--card)` surfaces, thin `var(--border)`, 0–2px editorial shadow |
| Dark fallback | CSS gradient + backdrop blur + semantic `--glass-*` tokens |
| Dark Chromium enhancement | SVG `backdrop-filter: url(#...)` khi capability probe pass |
| Mobile nav material | CSS/SVG liquid glass via `.mobile-floating-nav`; light CSS can flatten the nav |

Shared classes:

- `.glass-surface`: dialog, drawer, panel/sheet;
- `.glass-card`: content card có hover lift;
- `.glass-inset`: recessed panel bên trong glass;
- `.lg-bevel`: Fresnel/specular rim;
- `.lg-dome`, `.ai-bubble-trigger`: round glass control;
- `.mobile-floating-nav`: mobile navigation pill.

Light-mode overrides in `app/globals.css` intentionally flatten `.glass-surface`, `.glass-card`, dialog/drawer content, sidebar, mobile nav, auth modal and skeletons. Dark mode keeps the original glass rules.

### Glass guardrails

- Liquid glass dùng một pipeline CSS/SVG duy nhất; không thêm WebGL/canvas renderer song song.
- `prefers-reduced-transparency: reduce` chuyển sang opaque `--glass-solid`.
- `prefers-reduced-motion: reduce` gần như tắt animation/transition.
- Không đặt `position: relative` cho `.ai-bubble-trigger`; nó phải giữ `fixed`.

## 8. Responsive và mobile

Thẻ nhóm cơ trong thư viện bài tập dùng chung cho Coach và Admin. Giữ lưới hai cột trên mobile, chuyển sang ba cột và đặt hình cạnh nhãn từ breakpoint `lg`. Dùng thang spacing Tailwind (4px mỗi đơn vị), gap 8–12px và padding 12px. Tên nhóm dùng 14px trên mobile và 16px từ `lg`, số bài tập dùng 12px.

Token của thẻ nằm trong `exercise-group-grid.module.css`. Nền thẻ lấy từ `card`, nền hình từ `muted`, vùng cơ được tô từ `primary`. Khi hover dùng `surface-hover`, khi nhấn dùng `primary-soft` và viền `primary`, khi focus bằng bàn phím dùng outline 2px theo `ring`. Cả thẻ là một nút với tên nhóm và số bài tập.

### Breakpoint chính

- Tailwind mobile-first.
- `md` = 768px là ranh giới shell quan trọng:
  - `< md`: ẩn sidebar, hiển thị floating bottom nav.
  - `md+`: hiển thị sidebar glass, ẩn bottom nav.
- `sm` chủ yếu đổi dialog/action layout; `lg`/`xl` dùng cho dashboard/chart grids.

### Mobile shell

- Mobile top header dùng chung cho mọi route trong authenticated shell: logo dẫn về role home, avatar (nút Menu với Admin) mở More sheet chứa các destination chưa có trên bottom nav cùng settings. Lọc theo href của `primaryItems` cho cả trainee/coach/admin, giữ toàn bộ nav items cho title lookup.
- Bottom nav: fixed, centered, `max-w-[390px]`, safe-area bottom; mỗi item có icon + nhãn ngắn bên dưới. Trainee dùng Home, Routine (`/schedule`), Progress và Nutrition trong một thanh bo tròn. Panel + có bốn ô: ghi cân nặng (`/trackweight?log=1`), Food database, Exercise search và AI Coach (`/chat`). Food database mở trên tab hiện tại. Thư viện bài tập bắt đầu tải ngay khi mở menu và hiển thị theo từng nhóm kết quả. Cả hai mở sheet sát đáy với hiệu ứng `mobile-sheet-rise` có hỗ trợ reduced motion. Workouts nằm trong More.
- Nội dung shell phải có padding bottom để không bị nav che.
- `ResumeWorkoutCard` nằm phía trên bottom nav; AI bubble có rule tránh đè workout chip.
- AI Coach không dùng floating bubble toàn cục. Trainee mở `/chat` từ panel + (mobile) hoặc nút ở lời chào dashboard (desktop, cạnh nút ghi cân nặng); coach mở cùng trang từ icon Sparkles; `ShellMain` không dành khoảng trống riêng cho AI.

### Dashboard trainee

- Dashboard và Routine dùng `scheduleEntries` từ cùng bộ dựng lịch backend: buổi recurring chưa hoàn thành dời về ngày trống từ hôm nay trong tuần hiện tại, buổi có ngày cố định giữ nguyên. Week Strip và Next Workout không suy lại từ `scheduledDay`. Start từ lịch hiệu lực truyền `logDate` là ngày thực tế; `plannedDate` vẫn theo lịch gốc. TodayWorkout ưu tiên session đang tập trong danh sách workout hiện hành; buổi hoàn thành dẫn về lịch để review.

- Trang chủ trả lời "hôm nay làm gì", rồi "tuần này tới đâu". Thứ tự: greeting + dải tuần → `CoachInviteCard` (khi có) → `TodayTasks` → `TodayWorkout` → `TodayGlance` (readiness + calo) → `WeeklyProgressCard` → `CoachFeedback` (chỉ khi coach nhận xét trong 7 ngày qua). `WeeklyProgressCard` tính theo tuần lịch T2–CN để khớp số buổi trong tuần; volume 7 ngày gần nhất (`WeekVolumeBars`), volume nhóm cơ và lịch sử buổi tập thuộc `/progress`; không thêm lại vào dashboard.
- `TodayWorkout` là khối `bg-primary` duy nhất của trang và chỉ khi buổi tập chưa xong; ngày nghỉ và buổi đã xong dùng nền nhẹ. Mọi thứ quanh nó giữ yên: dải tuần mobile dùng chung y nguyên ô ngày với Nutrition (`week-day-cell.tsx`), không thêm biến thể riêng cho từng trang, `DailyTaskCard` nằm trên thẻ `bg-card` với icon `bg-primary-soft`, nút hành động là nút primary đặc nhỏ (check-in: chạm cả thẻ), `TodayGlance` là hai thẻ, mỗi thẻ một `ProgressRing` có số ở giữa, kết luận bên cạnh và bốn số chi tiết bên dưới (check-in / calo từng bữa); calo dùng màu `info`; vòng sẵn sàng đổi màu theo mức (success/warning/destructive). Chữ trên nền primary luôn là `text-primary-foreground` đủ độ đậm, không giảm opacity (AA trên mọi palette). Từ `lg`, `TodayWorkout` chiếm hai cột, `TodayGlance` một cột cao bằng nó. Nút "Xem trước" cạnh nút bắt đầu phủ cả thẻ `TodayWorkout`, nên chạm bất kỳ chỗ nào cũng mở xem trước (kèm khuyến nghị trong ngày, RIR và link giáo án); trên thẻ hiện giai đoạn · RIR, còn khuyến nghị chỉ hiện khi khác "tập theo kế hoạch". `WeekStrip` desktop dùng cùng bộ chỉ báo trạng thái (tick, gạch bỏ lỡ, chấm màu split) với dải tuần mobile.
- `WorkoutFigure` vẽ `MuscleMap` ở mép phải thẻ buổi tập, tô nhóm cơ chính/phụ và tự canh khung nửa thân trên hoặc dưới; buổi không có nhóm cơ (cardio) thì không vẽ. Hình chỉ để trang trí, nhóm cơ luôn có dòng chữ đi kèm.
- Vòng tiến độ dùng `ui/progress-ring.tsx`; không vẽ lại SVG vòng tròn cho từng thẻ. Cột volume theo ngày dùng `progress/overview/day-volume-bars.tsx`.
- Coach nhận xét buổi tập không tạo notification, nên `CoachFeedback` là nơi báo cho học viên; sau 7 ngày nhận xét vẫn nằm trong chi tiết buổi tập ở Progress → History (`WorkoutLogComments`).
- Nội dung phụ thuộc giờ/ngày của người xem (lời chào, dải ngày) đọc qua `useSyncExternalStore` với server snapshot `null`, để markup SSR không mang timezone của server.

### Touch và safe area

- Dùng `env(safe-area-inset-*)` ở shell và fixed footer; sheet/modal thì để `BottomSheet` lo (xem Primitive conventions).
- Touch control mặc định tối thiểu 44px qua `pointer-coarse:*`; chip dense tối thiểu khoảng 40px.
- Input/select/textarea trên iOS có font floor 16px để tránh auto zoom.
- `touch-action: manipulation` trên interactive controls; trình duyệt thường vẫn bật pinch zoom, còn chế độ PWA đã cài đặt (`display-mode: standalone` / `html[data-pwa="standalone"]`) khóa zoom bằng `touch-action: pan-x pan-y`, `meta[name="viewport"]` (`maximum-scale=1, user-scalable=no`) và `PwaZoomLock`.
- Dùng `100dvh`/`100svh`, không dựa vào `100vh` cho full-screen mobile.

- `/chat` là màn hình mobile toàn viewport: ẩn shell header, resume chip và cả bottom nav suốt thời gian màn mở (`body:has([data-chat-page]) .mobile-liquid-glass-root`), nên composer chỉ chừa `env(safe-area-inset-bottom)` chứ không chừa chỗ cho nav; lối ra là back link theo role; header/composer có safe area, chiều cao và offset theo `visualViewport` khi bàn phím thay đổi. Desktop giữ shell và panel như bình thường. Message area cuộn riêng với overscroll containment.

## 9. Navigation theo role

Nguồn duy nhất: `components/layout/shell-nav.ts`.

- Báo lỗi/Góp ý nằm trong Settings (`components/settings/feedback-form.tsx`), dùng chung cho mọi role; không thêm bottom tab. Người dùng xem danh sách và chi tiết riêng qua `FeedbackPanel`. Admin mở `/admin?s=feedback` từ navigation để lọc, phân trang và cập nhật trạng thái có `expectedUpdatedAt`. API owner `lib/feedback/api.ts`, copy `lib/i18n/messages/feedback.ts`; private cache dùng `useUserQuery`. Ảnh chỉ có trong detail, tối đa 1 MB PNG/JPEG/WebP; context chỉ gửi pathname, version công khai và browser UA do backend đọc.

| Role | Items |
|---|---|
| Trainee | Dashboard, Workout, Meals, Progress, Schedule, Exercises, Add Coach; mobile giữ Home / Workouts / Routine / Nutrition / Progress, Exercises nằm trong account/More và desktop sidebar |
| Coach | Home, Clients, Programs, Exercises, Stats |
| Admin | Overview, Users, Coach Signups, Coach Requests, Connections, Programs, Exercises, Food Database, Broadcasts, Integrations, Audit, Feedback, Settings |

- Admin dùng `getAdminNavSections` cho sidebar và menu mobile với 3 nhóm quản lý, thư viện, hệ thống. `getAdminNavItems` thêm Settings cho danh sách phẳng. Cả `/admin` và `/admin?s=dashboard` đều mở Tổng quan. Ở Người dùng, danh sách và phân trang nằm trong cùng một cột, chi tiết hiển thị cạnh danh sách từ `xl` hoặc mở trong dialog theo yêu cầu ở màn hình nhỏ.
- Active matching dùng `isNavItemActive()`; Dashboard/Coach/Admin root cần exact behavior.
- Desktop variants nằm trong `components/layout/sidebar.tsx`.
- Mobile nav/More sheet nằm trong `components/layout/shell-header.tsx`.
- Không hard-code nav item riêng trong page; cập nhật `shell-nav.ts` rồi kiểm tra cả desktop/mobile và role guard.
- Coach desktop sidebar có nút thu gọn/mở rộng trong `BaseSidebar`: mở rộng 232px, thu gọn 72px với icon điều hướng và nhãn trợ năng. Nút Add client và menu tài khoản vẫn dùng được khi thu gọn; mobile giữ navigation hiện tại.
- Nút thu gọn dùng `PanelLeftClose`/`PanelLeftOpen`; roster dùng Button outline, Coach sidebar dùng ghost. `usePersistedCollapse` lưu preference riêng cho sidebar Coach, sidebar Trainee và roster trong localStorage, khôi phục sau reload và đồng bộ giữa các tab; server snapshot mở rộng để tránh hydration mismatch.
- Sidebar thu gọn thành dải icon 72px. Hover hoặc focus vào logo brand ở đầu chỉ đổi logo thành icon mở rộng; chỉ bấm nút mới mở sidebar 232px. Không tự mở hoặc overlay khi hover. Trạng thái mở/đóng được lưu sau reload.
- `SHELL_CONTAINER` trong `components/layout/shell-container.ts` chuẩn hoá 4 bậc container (`narrow` `3xl`, `compact` `5xl`, `default` `7xl`, `wide` `1500px`) dùng chung cho tiêu đề desktop (`ShellHeader`) và nội dung route để `h1` luôn thẳng mép trái với thẻ nội dung.
- `ShellMain` sở hữu thẻ `<main>` duy nhất của tài liệu; các trang con không được lồng `<main>` thứ hai. `ShellPageTitle` hỗ trợ `as="p"` ở trang detail có `h1` riêng (`/coach/trainees/[id]`) và hiển thị subtitle theo từng route từ `messages.shell.subtitles`.
- Cả Trainee, Coach và Admin dùng chung `activeStyle="primary"` trên `BaseSidebar`, gom `BrandLogo`, `NotificationBell` và nút thu gọn trên cùng một hàng khi mở rộng, bỏ link `← Back to Athlete View` bị redirect vòng và không lặp `/profile` trong danh sách Admin sidebar. Admin có preference `yeahbuddy-admin-sidebar-collapsed`; các role lưu trạng thái độc lập. Mobile bottom nav thống nhất `rounded-full` cho cả 3 role và hiển thị đủ 5 mục chính cho Coach.

## 10. i18n, accessibility và PWA

### i18n

- Ứng dụng đăng nhập giữ mặc định `en`. Năm trang SEO công khai dùng `?lang=vi/en`, sau đó cookie, mặc định `vi`. Proxy chuyển locale qua request header để layout, metadata và nội dung SSR dùng cùng ngôn ngữ. Root layout đọc headers nên các trang render động.
- `lib/seo.ts` quản lý URL chuẩn (tiếng Việt không query, tiếng Anh `?lang=en`), hreflang và ảnh chia sẻ. Đặt `NEXT_PUBLIC_SITE_URL=https://www.hominhduc.me` khi build. Chỉ trang công khai bật index. Đồng bộ `publicPaths` và matcher trong `proxy.ts` khi thêm trang.
- Client đọc `useLocale()`, server đọc `getServerMessages()`/`getServerLocale()`.
- Messages chia domain trong `lib/i18n/messages/*.ts` rồi merge ở `index.ts`.
- Thêm key phải cập nhật cả `en` và `vi` với cùng shape.
- Locale đổi bằng cookie và `router.refresh()`; `<html lang>` cũng được cập nhật.

### Accessibility

- Dùng Radix primitives cho dialog/focus/keyboard behavior.
- Icon-only control phải có `aria-label`; decorative label dùng `sr-only` khi cần.
- Body map dùng `role="img"`, group label và `data-muscle` cho vùng tương tác.
- Giữ focus ring semantic và keyboard action; không xóa outline mà không thay thế.
- Tôn trọng reduced motion/transparency; cho phép zoom ở tab trình duyệt thường và khóa zoom ở chế độ PWA standalone (`PwaZoomLock`).

### PWA

- `public/manifest.json`: standalone (`display_override: ["standalone", "minimal-ui"]`), portrait, `background_color`/`theme_color` đồng bộ `#e8ecf3` với theme sáng mặc định (`ThemeProvider`), shortcuts Workout/Meals/Progress/Schedule.
- `app/layout.tsx`: icons, `appleWebApp.statusBarStyle: "black-translucent"` để header bám sát mép trên dưới status bar iOS ở cả theme sáng và tối, `viewport-fit: cover`.
- Chế độ standalone PWA (`@media (display-mode: standalone)` & `html[data-pwa="standalone"]`) tắt `user-select`/`-webkit-touch-callout` trên chrome/nav/button (giữ nguyên trên input/textarea) và chặn `overscroll-behavior: none`. `InstallPrompt` luôn ưu tiên trước `PushPermissionPrompt` trên trình duyệt mobile (không đè nhau ở mốc 8s); cả `PushPermissionPrompt` lẫn `ResumeWorkoutCard` neo mép phải trên desktop (`md:right-6`) để độc lập với trạng thái thu gọn sidebar. `SyncStatusBadge` hiện diện cả ở `DashboardGreeting` (mobile/desktop `/dashboard`) lẫn `ShellHeader`; `PullToRefresh` bỏ qua `/chat` và `/workout/*/start`, có phản hồi ngưỡng màu primary + haptic nhẹ.
- App icons sinh bằng `npm run icons`.
- `ServiceWorkerRegistrar` đăng ký `public/sw.js`; push permission chỉ được hỏi từ thao tác bật switch của người dùng.
- Shell trainee idle-prefetch workout collection rồi chuẩn bị offline cho session đang active, workout hiệu lực hôm nay và session chưa hoàn thành kế tiếp: detail được seed vào TanStack Query, full logger snapshot nằm trong IndexedDB và exact `/workout/[id]/start` page shell được Service Worker warm. Offline Start/Resume dùng document navigation để worker phục vụ shell; logger ghi draft/log vào queue và tự sync khi online/foreground.
- `OfflineRouteWarmer` (mount trong `AppProviders`) warm tuần tự 6 route trainee (`/dashboard`, `/workout`, `/schedule`, `/meals`, `/progress`, `/trackweight`) lúc idle mỗi lần khởi động và khi có mạng trở lại. Bắt buộc: điều hướng bằng `<Link>` chỉ fetch RSC payload nên worker không bao giờ thấy document để cache — route nằm trong `OFFLINE_PAGE_PREFIXES` vẫn vô dụng nếu không được warm.
- `start_url` là `/`, mà `/` là redirect phía server nên không bao giờ cache được. Khi offline, worker trả một document bounce (`location.replace` + meta refresh) sang `/dashboard` nếu trang đó có trong cache. Không dùng 3xx: navigation request mang `redirect: "manual"`, trả redirect response sẽ thành fetch error.
- Session đang tập được ghi hai nơi: localStorage (đồng bộ) và IndexedDB draft (bất đồng bộ). Khi khôi phục phải so `updatedAt` qua `pickNewerStoredWorkoutSession`, vì app bị kill giữa hai lệnh ghi sẽ để IndexedDB chậm một nhịp.
- Session Supabase mất không đồng nghĩa đăng xuất: dùng `hasStoredSupabaseSession()` (cookie `sb-*-auth-token`) chứ không dùng `navigator.onLine` — wifi có sóng nhưng chết uplink vẫn báo `true`. `clearOfflineUserData()` chỉ được chạy khi thực sự đổi sang account khác hoặc khi `signOut()` gọi tường minh.
- `PushSubscriptionAccountSync` rebind endpoint hiện có theo account + locale sau đăng nhập và khi Service Worker báo subscription đổi. Logout revoke ownership trên backend trước khi xóa Supabase session, nhưng giữ browser endpoint để account kế tiếp có thể rebind an toàn.
- iOS/iPadOS chỉ hỗ trợ push khi chạy từ Home Screen. `lib/pwa/push-support.ts` phân biệt `ios_install_required` với browser thật sự không hỗ trợ để Settings hiển thị hướng dẫn đúng ngữ cảnh.
- Push copy dùng locale lưu theo từng subscription; Service Worker cập nhật app badge từ unread count. Notification bell đồng bộ lại badge khi mark read/all-read.
- Chạm OS notification thêm `pushNotification` vào internal URL; lifecycle client đánh dấu row đã đọc sau khi session sẵn sàng, invalidate notification cache rồi làm sạch URL. Nếu offline, id được giữ để retry khi reconnect/reload.
- Mỗi lần gửi được lưu bền vững theo notification × subscription ở backend; scheduler retry delivery tạm lỗi và endpoint 404/410 được revoke.
- Scheduler xóa theo batch các notification từ đủ 24 giờ kể từ lúc tạo, kể cả chưa đọc; delivery rows liên quan bị cascade delete.

## 11. Muscle map

### Layer ownership

| Layer | File |
|---|---|
| SVG renderer/front-back | `components/body/muscle-map.tsx`, `muscle-map-pair.tsx` |
| Artwork paths | `components/body/muscle-paths.front.ts`, `.back.ts`, `muscle-outline.ts` |
| Legacy group ↔ slug mapping | `lib/fitness/muscle-map.ts` |
| Primary/secondary profile resolution | `lib/fitness/muscle-profile.ts` |

- Routine/progress highlight phải đi qua `buildMuscleProfileHighlights()` hoặc helper mapping tương ứng.
- Approved explicit profile thắng legacy `muscleGroup`; pending/historical fallback về coarse group.
- Primary color luôn thắng secondary color.
- Không tô decorative slugs như head/hair/hands/feet.
- Pair front/back là presentation mặc định vì một view đơn có thể bỏ sót nhóm cơ.

## 12. Coding và testing conventions

### Component/code

- Named export cho component; Next route/layout/loading là ngoại lệ default export.
- Props/type đặt gần component hoặc domain type file khi dùng chung.
- Dùng dynamic import cho editor/chart/client bundle lớn khi đã có pattern lazy.
- Không expose Supabase service-role key ra client.
- Không duplicate serialized/date mapping; API helper chịu trách nhiệm map `Date`.
- Console chỉ cho `warn`/`error`; ESLint cảnh báo React Compiler legacy rules nhưng không được thêm error mới.

### Forms

- Hiện dùng controlled React state.
- Label phải gắn với input; error copy lấy từ messages nếu hiển thị cho user.
- Mutation có pending/disabled state và giữ lỗi API có thể hành động.
- Chỉ đưa RHF/Zod vào sau quyết định dependency rõ ràng; nếu thêm, cập nhật tài liệu này.

### Tests và validation

| Mục tiêu | Lệnh |
|---|---|
| Lint file đổi | `npx eslint <files>` |
| TypeScript | `npm run typecheck` |
| Unit/component tests | `npm test -- <pattern>` hoặc `npx vitest run <files>` |
| Semantic color contract | `npm run lint:colors` |
| Production integration | `npm run build` |

`npm run typecheck` chạy `next typegen` trước `tsc` để cập nhật route types theo source hiện tại, tránh dùng types từ một production build cũ.

- Tests frontend nằm trong `components/**/*.test.ts(x)`, `lib/**/*.test.ts(x)`.
- Component dùng query phải bọc QueryClientProvider; dùng helper `renderWithProviders` với client riêng, retry tắt cho mỗi test.
- Import chương trình dùng `import-program-dialog.tsx` và mapper `program-import-rows.ts`; nguồn Google có panel `google-program-source.tsx`, API typed trong `lib/fitness/api.ts`. Tab ẩn khi backend báo chưa cấu hình. Excel template Week 1 do `program-excel.ts` tạo; các file Workouts cũ vẫn được nhập.
- Set intensity tags are the coach's prescription, persisted on `ExerciseSet.intensityTag`. Coaches assign them per set in the routine builder (`SetIntensityTagPicker`); the logger renders a read-only badge (`IntensityTagBadge`) beside the set number and strips the tag from workout-log payloads, because the backend re-reads it from the plan. Never store a tag in active session storage — a device draft must not override what the coach set.
- Với responsive/theme/glass, cần visual test trên mobile và desktop; unit test không xác nhận canvas/CSS rendering.
- `npm run build` có thể cần network cho `next/font` và backend/Supabase-dependent SSR.

## 13. Yêu cầu → nơi chịu trách nhiệm

| Yêu cầu/bug | Đọc đầu tiên | Sau đó nếu cần |
|---|---|---|
| Màu, theme, contrast | `app/globals.css` | `theme-provider.tsx`, `app/layout.tsx` |
| Bottom nav/mobile menu | `components/layout/shell-header.tsx` | `shell-nav.ts`, glass CSS |
| Desktop sidebar | `components/layout/sidebar.tsx` | `shell-nav.ts`, sidebar tokens |
| Shared AI chat | `components/ai/chat-bubble.tsx` | `.ai-bubble-trigger` trong globals |
| Page shell/overlap/fixed UI | `app/(shell)/layout.tsx` | `components/layout/shell-main.tsx`, shell header, resume card, globals safe area |
| Dashboard card | `components/dashboard/*` | dashboard page SSR composition |
| Routine cards/filter/map popup | `components/workout/routines-workout-board.tsx` | routine builder, muscle profile helpers |
| Workout session logger | `app/workout/[id]/start/page.tsx` | session storage, workout API/types |
| Schedule/calendar | `components/schedule/weekly-calendar.tsx` | schedule page SSR loader, fitness API |
| Meals | `components/meals/meals-client.tsx` | fitness API/messages |
| Progress/chart | `components/progress/*` | progress page initial fetch, Recharts |
| Thẻ chia sẻ/xuất ảnh | `components/share/share-stats-dialog.tsx` | `components/share/stats-share-card.tsx`, `lib/share/*`, token `--share-*` |
| Coach program editor | `components/coach/program-editor.tsx` | program page, fitness API/types |
| Exercise picker/search | `components/exercises/*` | exercise search/display helpers |
| Trainee exercise library | `app/(shell)/exercises/*`, `components/exercises/trainee-exercise-library-client.tsx` | Shared read-only `ExerciseLibraryPanel`; `useExercises` và public catalogue API; không có thao tác quản lý |
| Muscle highlight sai | `lib/fitness/muscle-profile.ts` | muscle-map mapping, renderer |
| Dialog/sheet/input/button chung | `components/ui/*` | globals glass/data-slot rules |
| Login/session/profile | auth component/provider | `lib/auth/*`, Supabase client/server |
| Copy/ngôn ngữ | domain file trong `lib/i18n/messages` | locale provider/server |
| Metadata/PWA/font | `app/layout.tsx` | manifest, icon script |
| Splash/màn hình khởi động | `components/layout/app-splash.tsx` | `app/loading.tsx`, `app/(shell)/loading.tsx` |
| API URL/proxy | `lib/supabase/config.ts` | `next.config.mjs`, domain API helper |

## 14. Checklist thay đổi frontend

Trước khi sửa:

- Xác định route, role và server/client boundary.
- Xác định owner theo bảng trên; tránh broad search.
- Kiểm tra primitive/token/message/helper đã tồn tại.

Trong khi sửa:

- Dùng semantic tokens và `cn()`.
- Nếu thêm color role mới: định nghĩa cho các họ light/dark trong `globals.css`, expose qua `@theme inline`, bổ sung contrast pair/test khi có text và cập nhật Design System Lab.
- Giữ toàn bộ theme, mobile/desktop, safe area và keyboard behavior.
- Nếu dùng effect/canvas, liệt kê visual dependencies như theme/size.
- Không fetch duplicate hoặc phá SSR initial data.

Sau khi sửa:

- Lint file đổi và typecheck.
- Chạy `npm run lint:colors` và contrast tests.
- Chạy test domain liên quan.
- Visual verify đúng breakpoint/theme nếu là UI bug.
- Cập nhật file này nếu architecture, token, route strategy, shared component hoặc convention thay đổi.

### Trainee dashboard (2026-12-17)
- `TodayTasks` giữ chỗ bằng skeleton trước hydration khi server seed cho thấy có task/insight để tránh layout shift.
- Active inline workout links expose `data-workout-resume-id`; the shared resume card observes this matching CTA on dashboard to avoid duplicated visible resume actions. Discard requires confirmation before clearing local/offline drafts.

- Workout completion reuses the existing actual-date dialog when the suggested log date differs from the coach schedule. URL logDate and restored start dates must pass the same check; explicit scheduledDate takes priority over scheduledDay. See lib/workout/log-date.ts.

- Hero trang chủ đặt tiêu đề HTML và màn hình điện thoại trên video nền tắt tiếng. Tư liệu trong `public/landing/cinema` gồm poster, video nền, bốn bản quay dữ liệu demo và phim 35 giây. Chỉ tải phim khi mở Dialog. Dùng ảnh tĩnh thay chuyển động tự phát khi bật giảm chuyển động hoặc trình duyệt báo tiết kiệm dữ liệu.
