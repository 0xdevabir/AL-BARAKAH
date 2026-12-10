# E-medicine: doctors first, over-the-counter pharmacy

From 2026-11 the product leads with doctor consultations. The pharmacy sells **only medicines
anyone may buy without a prescription**. Prescription-only, controlled and sensitive products are
not stocked, listed or sold.

## 1. OTC-only catalogue

| Piece | Where |
| --- | --- |
| Policy (allowlist of actives, topical-only actives, deny list, banned forms, eye-drop gate) | `libs/domain/src/otc.ts`, tests in `otc.test.ts` |
| Import refuses restricted rows | `libs/database/scripts/load-catalog.mjs`, `import-dims.mjs` |
| One-off clean-up of an existing DB | `pnpm catalog:purge` (dry run) → `pnpm catalog:purge -- --apply` |
| Admin create/edit refuses restricted products (`RESTRICTED_MEDICINE`) | `apps/core-service/src/catalog/catalog.module.ts` |
| Public search, product page, alternatives and categories hide anything flagged `isRx` | same |
| Orders refuse restricted items (`RX_NOT_SOLD`) | `apps/core-service/src/orders/orders.service.ts` |
| Doctor's ℞ only links pharmacy items that are OTC; other lines say "show this at a licensed pharmacy" | `consultations/rx.ts`, store booking page |

Purge rules: a medicine never ordered is deleted with its batches. One that appears on a past order
is kept for history but hidden, flagged `isRx`, and its stock is zeroed. Every step runs in one
transaction. A report is written to `libs/database/data/purge-report.tsv`.

> The allowlist is a pharmacist-style judgement, not a legal list. Check it against the current
> DGDA OTC list before going live, and edit `otc.ts`. Every import path and the admin form pick the
> change up automatically.

Against the bundled source data, the policy keeps 4,167 of 22,769 rows.

## 2. Consultation flows

| # | Flow | Patient | Doctor | Admin |
| --- | --- | --- | --- | --- |
| 1 | Find a doctor | `/doctors`: specialty, next free slot, consult count, **★ rating** | — | Invite and onboard |
| 2 | Book a slot / instant call | Slot, channel, reason → bKash; 10-minute hold | Queue → accept | — |
| 3 | **Health profile** | `/account/health`: DOB, sex, weight, blood group, allergies, conditions, current medicines; nudged on the booking review step | Shown at the top of the visit; allergies in red | — |
| 4 | **Reports & photos** | Up to 10 JPEG/PNG/WebP/PDF files per booking, private bucket, signed links | Listed in the visit panel | — |
| 5 | **Reschedule** | Same doctor, a free slot, up to 2 times, until the cancel window closes | Notified with the old and new times | — |
| 6 | **Cancel** | HOLD any time; CONFIRMED until `consultCancelHours` (default 2 h) before; an instant call until a doctor picks it up | Notified | Paid → "Refund due" in Consultations → Refunds, one-tap bKash refund |
| 7 | Call | Meet / WhatsApp / in-app video (Jitsi) | Join | — |
| 8 | e-Prescription | Order the OTC lines in one tap; Rx-only lines printed for a pharmacy | Composer warns the pharmacy is OTC only | Copy in Prescriptions |
| 9 | **Rate** | 1–5 stars and an optional note, once, after COMPLETED | Average shown in the dashboard stats | Shown in the consultation list |
| 10 | **Book again** | After a visit, "Book this doctor again" deep-links `/doctors?doctor=<id>` | — | — |

### API added

```
GET  /me/health                          PUT /me/health
GET  /consultations/:id/options          → canCancel, canReschedule, reschedulesLeft, canRate, reason, paid
POST /consultations/:id/cancel           { reason? }
POST /consultations/:id/reschedule       { startsAt }
POST /consultations/:id/rate             { rating 1-5, review? }
POST /consultations/:id/files/upload-url { contentType, name } → { key, url }
POST /consultations/:id/files            { key, name, contentType }
GET  /consultations/:id/files
GET  /doctor/bookings/:id/context        → health, files, previousVisits
```

Code: `apps/core-service/src/consultations/care.controller.ts` (`CareModule`).

### Schema (migration `20261123090000_emedicine`)

- `PatientProfile`: one row per user.
- `ConsultationFile`: key `consult/<consultationId>/<uuid>.<ext>`.
- `Consultation` gains `rescheduledCount`, `cancelledBy`, `cancelReason`, `rating` (CHECK 1–5), `review` and `ratedAt`.
- Setting `consultCancelHours`.

## 3. Rollout

1. `pnpm --filter @albarakah/database migrate:deploy`
2. `pnpm catalog:purge`, then read `libs/database/data/purge-report.tsv`
3. `pnpm catalog:purge -- --apply`
4. Deploy core-service, store and staff.

## 4. Next

- Follow-up reminders from `followUpDays` (worker job and notification).
- Automatic refunds on patient cancel, once bKash refunds are trusted unattended.
- Doctors replying to reviews; hiding abusive reviews.
- Medicine reminders from the ℞ schedule.

## 5. Live doctors, partner kiosks and doctor payouts (migration `20261201090000_live_doctors_kiosks`)

### Patient → doctor flow

1. **Triage.** The patient answers 4–5 short steps: who it's for, the main problem area, how long they've had it, how bad it is, and any red flags. `careArea()` in `libs/domain/src/care.ts` maps the answers to a specialty. Red flags send the patient to emergency care instead.
2. **Broadcast.** The request is created with `doctorId: null`. `LiveDesk` pushes `request.new` over SSE to every live doctor it suits.
   - **Widening:** if nobody takes it within half of `instantResponseMinutes`, it goes to all live doctors.
   - **Expiry:** after 3 × `instantResponseMinutes` it expires (`request.gone`).
3. **Pick up.** The doctor's portal shows a live board with a chime, a desktop notification and the triage summary. Whoever taps first claims the request (atomic), and the doctor's own always-on Google Meet link opens in a new tab. The patient sees the same link.
   - A doctor who can't continue can hand the patient back to the waiting list.
4. **Prescription.** The doctor can type the ℞, or photograph a handwritten one and upload it. Images are downscaled in the browser; up to 6 photos or PDFs. The patient sees them on the booking page.
5. **Credit.** When the doctor completes the session, their share (fee − `doctorCommissionPct`) is written to `DoctorLedgerEntry` at once.

### Going live

- `PUT /doctor/duty` works for every tier. It needs a Meet link on the profile (`MEET_REQUIRED`).
- The portal heartbeats every 10 minutes while live (and when the tab regains focus). The live flag is a Redis key with a 30-minute TTL, so a doctor who closes the laptop drops off the board on their own.

### Partner kiosks (e.g. a university medical centre)

- **Admin → Partners:** create the `Organization` (code, contact, optional `ratePoisha` per session; empty means the standard instant fee), then add a kiosk by phone number.
- **Desk:** the desk device signs in once with that number. `/doctors` becomes the kiosk desk. Each student enters their name and ID, does the triage, and is queued without paying. Students' histories stay separate even though they share the desk account.
- **Billing:** Admin → Partners → partner → Bill shows any month's requests, completed sessions, unique students, a by-problem breakdown and the session list, with CSV export. Only COMPLETED sessions are billed.

### Doctor payouts

- A worker job (every 6 hours) drafts one `DoctorPayout` per doctor for the month that just ended. **Admin → Doctor payouts → Draft payouts** does it on demand.
- Admin marks each payout paid (method and reference). The doctor's ledger allows ± adjustments with a reason.
- Doctors see all of this on **Doctor → Earnings**.

### Rollout

1. `pnpm --filter @albarakah/database migrate:deploy`
2. Deploy core-service, worker, store and staff.
3. Each doctor: add a Meet link on their profile, then go Live.
4. Admin: add partner organisations and kiosks.

## 6. Video calls, chat, the floating note taker, scanning and QR (migration `20261209090000_meetings_chat`)

| Piece | Where |
| --- | --- |
| Doctor connects Google (OAuth, `calendar.events` scope; refresh token AES-GCM encrypted) | `apps/core-service/src/meetings/google-calendar.ts`, Doctor → Profile |
| Doctor schedules / moves / cancels / starts a call; a Calendar event with its own Meet link, or the doctor's room | `meetings.service.ts`, `meetings.controller.ts`, booking sheet → Video calls |
| Accepting a scheduled booking books its call automatically | `ConsultationsService.respond` → `MeetingsService.forAcceptedBooking` |
| Both sides: inbox + live push + email; patient also SMS. Reminder at −10 min, "join now" at start (worker `meetings`, every minute) | `notifications/alerts.ts`, `MeetingsService.tick` |
| Call banner with chime and desktop notification in every portal | `CallAlerts` in `libs/ui/src/care.tsx` |
| Patient ↔ doctor chat (photos/PDFs, read ticks, typing), open while booked and ≥ 7 days after | `meetings/chat.controller.ts`, `ChatPanel` |
| Floating note taker (notes, ℞, files, chat); pops out over Meet in Chrome/Edge; draft saved to the server | `web/staff/src/components/VisitDock.tsx`, `lib/draft.ts`, `PUT /doctor/bookings/:id/draft` |
| Scanner: finds the page, straightens it, lifts shadows, saves all pages as one PDF | `libs/ui/src/scan.ts`, `pdf.ts`, `web/staff/src/components/Scanner.tsx` |
| Patients see scanned PDFs as pages, even in the Android app | `DocPages` |
| QR / share link (HMAC token, no sign-in): prescription, scans, follow-up date and calls | `meetings/share.controller.ts`, store `/r`, kiosk session page and printed slip |

The patient's booking API no longer returns the doctor's private notes or draft.

R2: the bucket's CORS policy must allow `GET` and `PUT` from the site's origin (scanned PDFs are read in the browser to show their pages).
