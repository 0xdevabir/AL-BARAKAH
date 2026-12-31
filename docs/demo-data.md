# Demo data

`pnpm db:seed` fills a local or test database with people, partners and history to try every screen with. It refuses to run when `NODE_ENV` is `production`: demo doctors on the live site could be booked and paid by real patients.

Running it again adds only what is missing. The people are invented, and their doctors have no photos on purpose.

## Signing in

With `DEMO_LOGIN=true`, `/login` has one button for each demo account (customer, doctor, rider, centre admin, centre staff, centre kiosk, super admin). In production the super admin button also needs `DEMO_ADMIN=true`. Everyone below signs in on the same page with their number and the password `demo-2026`.

| Partner | Role | Name | Number |
| --- | --- | --- | --- |
| Greenfield Medical Centre | Admin | Rashed Mahmud | 01700000200 |
| | Admin | Shirin Akhter | 01700000201 |
| | Desk staff | Mitu Rani | 01700000202 |
| | Desk staff | Jahid Hasan | 01700000203 |
| Padma Health Centre | Admin | Kamrul Hasan | 01700000210 |
| | Desk staff | Salma Begum | 01700000212 |
| Shapla Community Clinic | Admin | Nargis Parvin | 01700000220 |
| | Desk staff | Babul Mia | 01700000222 |

Kiosks have no number. Sign in as the centre's admin, open Team, and choose Get code for "Main gate", "Ladies hall", "Factory floor clinic" or "Reception". On the kiosk, open `/login` and choose "Set up a kiosk for a medical centre".

| Doctor | Specialty | Number |
| --- | --- | --- |
| Dr. Tahmina Akter | Pediatrics | 01700000102 |
| Dr. Rezaul Haque | Cardiology | 01700000103 |
| Dr. Sharmin Sultana | Gynecology & Obstetrics | 01700000104 |
| Dr. Imran Kabir | Dermatology | 01700000105 |
| Dr. Farzana Yasmin | Psychiatry | 01700000106 |
| Dr. Mahbub Alam | Orthopedics | 01700000107 |
| Dr. Lubna Hossain | Endocrinology | 01700000108 |
| Dr. Asif Chowdhury | Gastroenterology | 01700000109 |
| Dr. Nabila Islam | General Physician | 01700000110 |

Riders: 01700000300 and 01700000301. Customers: 01700000400 to 01700000405.

## What is in it

- Four centres (these three and Demo Medical Centre) with patients, 80 days of visits, paid bills and one that is due
- Doctors with working hours, past visits, prescriptions, star ratings and earnings; none is on duty until they switch it on
- Seven customers (Demo Customer is one) with past visits and orders at every stage, from placed to delivered
