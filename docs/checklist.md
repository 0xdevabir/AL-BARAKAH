# BarakaBari checklist

One line per part. A box is ticked only when the part is built, checked in a real browser, tested and pushed to `main`.
Pushing to `main` does not update the live site; that is a separate deploy.

## A. Video calling (own system, no Google Meet)
- [x] Doctor picks up → the kiosk or phone rings full screen; answer with video, answer with sound only, or decline
- [x] Live video and sound both ways, mute, camera on/off, switch front/back camera, signal bars, call timer
- [x] Full screen ↔ small panel without dropping the call; movable self view; controls hide when idle
- [x] Two-browser test of a whole call (`apps/e2e/tests/call.spec.ts`)
- [ ] TURN server on the live site, needed for many calls on mobile data (`TURN_URLS`, `TURN_SECRET`)

## B. Medical centre kiosk
- [x] Desk: today's patients and the start button
- [x] New visit: name, photo, area, symptoms, how long, warning signs, with motion in both directions
- [x] Finding a doctor → doctor found → call
- [x] Prescription, QR hand-over and finish screen
- [x] Patients, patient record, history, reports, billing, bill, team
- [x] Admin account for each centre: overview, settings (name, logo, colours, kinds of care, contact), team, other admins
- [x] Kiosk account for each shared device, signed in with a one-time code or QR from the centre's admin
- [x] BarakaBari's admin creates a partner together with its admin account

## 1. Foundation
- [x] CI green on `main`
- [x] Browser tests for the current screens: `staff.spec.ts` runs an order through office and rider, and checks every page of every role at 320–1280 px
- [x] Shared tokens and motion; buttons, lists, sheets, tab bars, skeletons, toasts
- [x] Loading, error and not-found screens in all three apps

## 2. Front page and doctors
- [x] `/` call panel that rings and ends in a prescription, online-now button, doctor portraits, help areas, how it works, pharmacy, FAQ, footer
- [ ] Written reviews on the site (needs patients to agree first; star counts are shown until then)
- [x] `/doctors` portrait cards, search, filters, sorting, instant consult
- [x] `/doctors/[id]` shareable profile with next free times and a sticky Book button
- [x] Doctor photo tool: crop, resize, admin upload
- [x] Page titles, share previews, sitemap

## 3. Consultation
- [x] Booking: slot picker, hold timer, health check, bKash; instant triage and waiting
- [x] `/doctors/bookings`, `/doctors/bookings/[id]`
- [x] `/c` guest call, `/r` shared prescription
- [x] Medicine plan with daily ticks; follow-up and medicine reminders

## 4. Pharmacy
- [x] `/search`, `/medicine/[slug]`
- [x] `/cart`, `/checkout`
- [x] `/orders`, `/orders/[id]`
- [x] `/prescription`, `/requests`

## 5. Account
- [x] `/login`, `/account`, `/account/health`, `/notifications`
- [x] Android: safe areas, Back, haptics, keyboard, printing, bKash inside the app, no-connection page, new icon
- [ ] Android push (needs a Firebase project and its `google-services.json`) and a release signing key

## 6. Doctor portal
- [x] `/doctor`, bookings, visit panel, prescription writer, photo reading
- [x] Patients, availability, earnings, insights, inbox, profile
- [x] `/join`, `/onboarding`

## 7. Rider
- [x] `/delivery`, history, earnings

## 8. Admin
- [x] Dashboard, orders, deliveries, medicines, zones, customers, prescriptions
- [x] Consultations, people, doctors, partners, invoices, payouts
- [x] Finance, mail, inbox, audit, settings

## 9. Finish
- [ ] Bangla / English, if wanted
- [x] Speed, accessibility and security pass; full browser run of every role
