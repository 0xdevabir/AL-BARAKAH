import { randomBytes, scryptSync } from 'node:crypto';
import { CARE_AREAS, dhakaMonthKey, dhakaMonthRange, doctorSharePoisha } from '@albarakah/domain';
import type { createPrisma } from './index.js';

type Prisma = ReturnType<typeof createPrisma>;
type Area = (typeof CARE_AREAS)[number]['key'];

/** Every account below signs in on /login with its number and this password. seed.ts refuses to run in production. */
export const DEMO_PASSWORD = 'demo-2026';

const DAY = 86_400_000;
const COMMISSION_PCT = 20;
const phone = (n: number) => `+8801700000${String(n).padStart(3, '0')}`;

/** The same "random" data on every fresh database, so two people testing see the same thing. */
let state = 20261225;
const rnd = () => ((state = (state * 48271) % 2147483647) / 2147483647);
const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)]!;
const between = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));

function hash(password: string): string {
  const [N, r, p] = [1 << 15, 8, 1]; // as in auth-service
  const salt = randomBytes(16);
  const key = scryptSync(password.normalize('NFKC'), salt, 32, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return ['scrypt', N, r, p, salt.toString('base64'), key.toString('base64')].join('$');
}

/** Invented people. No photos: the apps draw their initials until a real doctor adds their own picture. */
const doctors: { name: string; area: Area; specialty: string; fee: number; years: number; degrees: string; bio: string; days: number[]; from: number; hours: number }[] = [
  { name: 'Dr. Tahmina Akter', area: 'child', specialty: 'Pediatrics', fee: 80_000, years: 12, degrees: 'MBBS, DCH, FCPS (Pediatrics)', days: [0, 1, 2, 3, 4], from: 17, hours: 3, bio: 'I look after newborns, babies and school children. Fever, feeding, growth and vaccines are most of my day.' },
  { name: 'Dr. Rezaul Haque', area: 'heart', specialty: 'Cardiology', fee: 120_000, years: 18, degrees: 'MBBS, MD (Cardiology)', days: [6, 0, 1, 2], from: 18, hours: 3, bio: 'High blood pressure, palpitations and life after a heart attack. Please have your ECG and reports ready.' },
  { name: 'Dr. Sharmin Sultana', area: 'women', specialty: 'Gynecology & Obstetrics', fee: 100_000, years: 14, degrees: 'MBBS, FCPS (Gynae & Obs)', days: [6, 1, 2, 3, 4], from: 10, hours: 3, bio: 'Pregnancy care, period problems and PCOS, in private and without hurry.' },
  { name: 'Dr. Imran Kabir', area: 'skin', specialty: 'Dermatology', fee: 70_000, years: 9, degrees: 'MBBS, DDV', days: [0, 1, 2, 3, 4, 6], from: 19, hours: 2, bio: 'Acne, fungal infections, allergy and hair fall. Clear photos in daylight help me a lot.' },
  { name: 'Dr. Farzana Yasmin', area: 'mind', specialty: 'Psychiatry', fee: 100_000, years: 11, degrees: 'MBBS, MPhil (Psychiatry)', days: [6, 0, 2, 4], from: 16, hours: 4, bio: 'Anxiety, low mood, sleep and exam stress. The first visit is mostly listening.' },
  { name: 'Dr. Mahbub Alam', area: 'bones', specialty: 'Orthopedics', fee: 90_000, years: 16, degrees: 'MBBS, MS (Orthopedics)', days: [0, 1, 3, 4], from: 18, hours: 2, bio: 'Back pain, knees, sprains and sports injuries, with exercises you can do at home.' },
  { name: 'Dr. Lubna Hossain', area: 'diabetes', specialty: 'Endocrinology', fee: 100_000, years: 13, degrees: 'MBBS, MD (Endocrinology)', days: [6, 0, 1, 3], from: 9, hours: 3, bio: 'Diabetes, thyroid and weight. We set one or two targets at a time and check them together.' },
  { name: 'Dr. Asif Chowdhury', area: 'stomach', specialty: 'Gastroenterology', fee: 100_000, years: 10, degrees: 'MBBS, MD (Gastroenterology)', days: [0, 2, 3, 4], from: 20, hours: 2, bio: 'Acidity, long-running belly pain, liver problems and what to eat with them.' },
  { name: 'Dr. Nabila Islam', area: 'general', specialty: 'General Physician', fee: 50_000, years: 5, degrees: 'MBBS, PGT (Medicine)', days: [0, 1, 2, 3, 4, 6], from: 14, hours: 4, bio: 'Everyday illness for the whole family: fever, cough, blood pressure and reading your reports.' },
];

const centres = [
  {
    slug: 'greenfield', code: 'GRN', name: 'Greenfield University Medical Centre', displayName: 'Greenfield Medical Centre', tagline: 'Care on campus, from class to exam week',
    primaryColor: '#0f6b4f', accentColor: '#d98a1f', welcomeText: 'Hello. A doctor can see you here in a few minutes.', patientNoun: 'Student', memberIdLabel: 'Student ID', memberIdRequired: true,
    careAreas: ['general', 'skin', 'mind', 'women', 'eye', 'stomach'], ratePoisha: 30_000, visits: 130, prefix: '231-15-',
    admin: 'Rashed Mahmud', secondAdmin: 'Shirin Akhter', desk: ['Mitu Rani', 'Jahid Hasan'], kiosks: ['Main gate', 'Ladies hall'],
  },
  {
    slug: 'padma-textiles', code: 'PDM', name: 'Padma Textiles Worker Health Centre', displayName: 'Padma Health Centre', tagline: 'A doctor on every shift',
    primaryColor: '#1f4e8c', accentColor: '#c8452f', welcomeText: 'Tell us what is wrong. The visit is paid by the company.', patientNoun: 'Worker', memberIdLabel: 'Card number', memberIdRequired: true,
    careAreas: ['general', 'women', 'bones', 'breathing', 'eye', 'skin'], ratePoisha: 25_000, visits: 95, prefix: 'PT-',
    admin: 'Kamrul Hasan', secondAdmin: null, desk: ['Salma Begum'], kiosks: ['Factory floor clinic'],
  },
  {
    slug: 'shapla-care', code: 'SHP', name: 'Shapla Community Clinic', displayName: 'Shapla Community Clinic', tagline: 'Specialists for our neighbourhood',
    primaryColor: '#8a2f5d', accentColor: '#2b8f8a', welcomeText: 'Welcome. Sit down, and we will connect you to a doctor.', patientNoun: 'Patient', memberIdLabel: 'Patient number', memberIdRequired: false,
    careAreas: ['general', 'child', 'women', 'heart', 'diabetes', 'bones'], ratePoisha: 35_000, visits: 60, prefix: 'SC-',
    admin: 'Nargis Parvin', secondAdmin: null, desk: ['Babul Mia'], kiosks: ['Reception'],
  },
];

const people = [
  ['Arif Hossain', 'MALE'], ['Sadia Rahman', 'FEMALE'], ['Tanvir Ahmed', 'MALE'], ['Mim Akter', 'FEMALE'], ['Rakib Islam', 'MALE'], ['Nadia Khan', 'FEMALE'],
  ['Sohel Rana', 'MALE'], ['Jannatul Ferdous', 'FEMALE'], ['Fahim Shahriar', 'MALE'], ['Ritu Das', 'FEMALE'], ['Shuvo Roy', 'MALE'], ['Anika Tabassum', 'FEMALE'],
  ['Hasan Ali', 'MALE'], ['Moushumi Akter', 'FEMALE'], ['Nayeem Uddin', 'MALE'], ['Puja Saha', 'FEMALE'], ['Omar Faruk', 'MALE'], ['Lamia Haque', 'FEMALE'],
] as const;

/** What was found and advised, by kind of care. Over-the-counter items only, as the store sells nothing else. */
const findings: Partial<Record<Area, [string, [string, string, number][], string]>> = {
  general: ['Viral fever', [['Napa 500 mg', '1+1+1', 3], ['Ceevit 250 mg', '0+1+0', 7]], 'Rest and plenty of water. Call again if the fever lasts more than three days.'],
  child: ['Common cold', [['Ace Syrup', '1+1+1', 3]], 'Keep feeding as normal. Come back if breathing becomes fast.'],
  women: ['Painful periods', [['Ibuprofen 400 mg', '1+0+1', 3], ['Calbo D', '0+0+1', 30]], 'Take the pain relief after food. A warm compress helps.'],
  skin: ['Allergic rash', [['Alatrol 10 mg', '0+0+1', 7]], 'Stop the new soap. Keep the skin dry.'],
  stomach: ['Acidity', [['Antacid Plus', '1+1+1', 5]], 'Eat smaller meals and nothing for two hours before bed.'],
  breathing: ['Cough after a cold', [['Tusca Syrup', '1+1+1', 5]], 'Avoid smoke and dust. A chest X-ray if it lasts three weeks.'],
  heart: ['Raised blood pressure', [], 'Measure it twice a day for a week and bring the numbers.'],
  diabetes: ['High blood sugar', [], 'Fasting sugar and HbA1c before the next visit. Walk for 30 minutes a day.'],
  bones: ['Lower back strain', [['Napa 500 mg', '1+0+1', 5]], 'Keep moving gently. No heavy lifting for two weeks.'],
  eye: ['Itchy eyes, allergy', [['Fexo 120 mg', '0+0+1', 7]], 'Do not rub. Wash with clean cool water.'],
  mind: ['Exam stress, poor sleep', [], 'Same bedtime every night and no screen in bed. We talk again in two weeks.'],
};

const prescriptionFor = (area: Area) => {
  const [diagnosis, items, advice] = findings[area] ?? findings.general!;
  return { diagnosis, advice, followUpDays: 0, items: items.map(([medicine, frequency, days]) => ({ medicine, dose: '', frequency, days, instructions: 'After food' })) };
};
const symptomsOf = (area: Area) => {
  const all: readonly string[] = CARE_AREAS.find((a) => a.key === area)!.symptoms;
  const start = between(0, all.length - 2);
  return all.slice(start, start + between(1, 2));
};

/** Partners, doctors, patients, past visits, bills and orders to test with. Each block is skipped once it exists. */
export async function seedDemo(prisma: Prisma) {
  const passwordHash = hash(DEMO_PASSWORD);
  const now = new Date();
  // Today at midnight in Dhaka, so visits fall in opening hours whatever the computer's own time zone is.
  const midnight = Math.floor((now.getTime() + 6 * 3_600_000) / DAY) * DAY - 6 * 3_600_000;
  const at = (daysAgo: number, minute: number) => new Date(midnight - daysAgo * DAY + minute * 60_000);

  const doctorIds: { id: string; area: Area; fee: number }[] = [];
  for (const [i, d] of doctors.entries()) {
    const n = i + 2; // DEMO-0001 is Dr. Demo Rahman
    const user = await prisma.user.upsert({
      where: { phone: phone(100 + n) }, update: {},
      create: { phone: phone(100 + n), name: d.name, role: 'DOCTOR', passwordHash },
    });
    const doctor = await prisma.doctor.upsert({
      where: { userId: user.id }, update: {},
      create: {
        userId: user.id, bmdcNo: `DEMO-${String(n).padStart(4, '0')}`, specialty: d.specialty, feePoisha: d.fee, bio: d.bio,
        qualifications: d.degrees, experienceYears: d.years, workplace: 'Demo hospital', languages: ['Bangla', 'English'],
        onboardedAt: now, channels: n % 3 ? ['GOOGLE_MEET'] : ['GOOGLE_MEET', 'WHATSAPP'], whatsapp: phone(100 + n),
        availability: { create: d.days.map((weekday) => ({ weekday, startMinute: d.from * 60, endMinute: (d.from + d.hours) * 60, slotMinutes: 20 })) },
      },
    });
    doctorIds.push({ id: doctor.id, area: d.area, fee: d.fee });
  }
  const demoDoctor = await prisma.doctor.findUniqueOrThrow({ where: { bmdcNo: 'DEMO-0001' } });
  const generalists = [demoDoctor.id, doctorIds.find((d) => d.area === 'general')!.id];
  const doctorFor = (area: Area) => doctorIds.find((d) => d.area === area && d.area !== 'general')?.id ?? pick(generalists);

  /** One finished (or missed) visit, and what the doctor earned from it. */
  async function visit(v: { code: string; doctorId: string; customerId: string; startsAt: Date; area: Area; fee: number; age: number; sex: string; patientPhone: string; kind: 'INSTANT' | 'SCHEDULED'; centre?: { organizationId: string; patientId: string; patientName: string; memberId: string } }) {
    const roll = rnd();
    const status = roll < 0.9 ? 'COMPLETED' : roll < 0.96 ? 'NO_SHOW' : 'CANCELLED';
    const done = status === 'COMPLETED';
    const symptoms = symptomsOf(v.area);
    const seconds = done ? between(180, 840) : 0;
    const endedAt = new Date(v.startsAt.getTime() + seconds * 1000);
    const c = await prisma.consultation.create({
      data: {
        code: v.code, doctorId: v.doctorId, customerId: v.customerId, kind: v.kind, channel: v.kind === 'INSTANT' ? 'IN_APP' : 'GOOGLE_MEET', status, feePoisha: v.fee,
        startsAt: v.startsAt, endsAt: new Date(v.startsAt.getTime() + 20 * 60_000), acceptedAt: v.startsAt, createdAt: new Date(v.startsAt.getTime() - between(1, 9) * 60_000),
        reason: symptoms.join(', '), patientPhone: v.patientPhone, specialty: v.area, callSeconds: seconds,
        triage: { forWhom: 'SELF', age: v.age, sex: v.sex, area: v.area, symptoms, duration: pick(['TODAY', 'DAYS', 'WEEK']), severity: pick(['MILD', 'MILD', 'MODERATE']), redFlags: [] },
        ...(done ? { prescription: prescriptionFor(v.area), prescribedAt: endedAt } : {}),
        ...(done && rnd() < 0.6 ? { rating: pick([5, 5, 5, 4, 4, 3]), ratedAt: endedAt } : {}),
        ...v.centre,
      },
    });
    if (done) {
      await prisma.doctorLedgerEntry.create({
        data: { doctorId: v.doctorId, consultationId: c.id, type: 'EARNING', amountPoisha: doctorSharePoisha(v.fee, COMMISSION_PCT), createdAt: endedAt },
      });
    }
  }

  let account = 200;
  let visitNo = 0;
  async function centre(org: { id: string; code: string }, deskId: string, spec: { visits: number; prefix: string; ratePoisha: number; careAreas: readonly string[]; patients: number }) {
    if (await prisma.centrePatient.count({ where: { organizationId: org.id } })) return;
    const patients = [];
    for (let i = 0; i < spec.patients; i++) {
      const [name, sex] = people[i % people.length]!;
      patients.push(await prisma.centrePatient.create({
        data: {
          organizationId: org.id, name, sex, phone: '', memberId: `${spec.prefix}${1001 + i * 7}`, birthYear: between(1975, 2006),
          allergies: pick(['', '', '', 'Penicillin', 'Dust']), conditions: pick(['', '', '', 'Asthma', 'High blood pressure']),
        },
      }));
    }
    const last = new Map<string, Date>();
    for (let i = 0; i < spec.visits; i++) {
      // Spread over 80 days, never in the future.
      const startsAt = at(1 + Math.floor((i / spec.visits) * 80), 9 * 60 + ((i * 37 + org.code.charCodeAt(0)) % 600) + ++visitNo / 60_000); // + one ms each: a doctor cannot have two visits at one instant
      const p = pick(patients);
      const area = pick(spec.careAreas) as Area;
      await visit({
        code: `DEMO-${org.code}-${i + 1}`, doctorId: doctorFor(area), customerId: deskId, startsAt, area, fee: spec.ratePoisha, kind: 'INSTANT',
        age: now.getFullYear() - p.birthYear!, sex: p.sex, patientPhone: '', centre: { organizationId: org.id, patientId: p.id, patientName: p.name, memberId: p.memberId! },
      });
      if (!last.has(p.id)) last.set(p.id, startsAt); // newest first
    }
    for (const p of patients) await prisma.centrePatient.update({ where: { id: p.id }, data: { lastVisitAt: last.get(p.id) ?? at(80, 600) } });

    // Bills for the months that are over: the newest is waiting to be paid, the older ones are settled.
    let month = dhakaMonthKey(now);
    for (let back = 1; back <= 3; back++) {
      month = dhakaMonthKey(new Date(dhakaMonthRange(month).start.getTime() - DAY));
      const { start, end } = dhakaMonthRange(month);
      const where = { organizationId: org.id, status: 'COMPLETED' as const, partnerInvoiceId: null, createdAt: { gte: start, lt: end } };
      const sum = await prisma.consultation.aggregate({ where, _sum: { feePoisha: true }, _count: { _all: true } });
      if (!sum._count._all) continue;
      const invoice = await prisma.partnerInvoice.create({
        data: {
          number: `${org.code}-${month}`, organizationId: org.id, month, sessions: sum._count._all, amountPoisha: sum._sum.feePoisha ?? 0, dueAt: new Date(end.getTime() + 15 * DAY), createdAt: end,
          ...(back > 1 ? { status: 'PAID' as const, method: 'Bank transfer', reference: `DEMO-${month}`, paidAt: new Date(end.getTime() + 9 * DAY) } : {}),
        },
      });
      await prisma.consultation.updateMany({ where, data: { partnerInvoiceId: invoice.id } });
    }
  }

  for (const c of centres) {
    const { visits, prefix, admin, secondAdmin, desk, kiosks, ...profile } = c;
    const org = await prisma.organization.upsert({
      where: { slug: c.slug }, update: {},
      create: { ...profile, contactName: admin, contactPhone: phone(account), supportPhone: phone(account) },
    });
    const member = (number: string, name: string, partnerRole: 'OWNER' | 'DESK' | 'KIOSK') =>
      prisma.user.upsert({
        where: { phone: number }, update: {},
        create: { phone: number, name, role: 'PARTNER', kioskOrgId: org.id, partnerRole, ...(partnerRole === 'KIOSK' ? {} : { passwordHash }) },
      });
    await member(phone(account), admin, 'OWNER');
    if (secondAdmin) await member(phone(account + 1), secondAdmin, 'OWNER');
    const staff = [];
    for (const [i, name] of desk.entries()) staff.push(await member(phone(account + 2 + i), name, 'DESK'));
    for (const [i, name] of kiosks.entries()) await member(`kiosk:demo-${c.slug}-${i + 1}`, name, 'KIOSK');
    account += 10;
    await centre(org, staff[0]!.id, { visits, prefix, ratePoisha: c.ratePoisha, careAreas: c.careAreas, patients: 16 });
  }
  const demoOrg = await prisma.organization.findUniqueOrThrow({ where: { slug: 'demo' } });
  const demoDesk = await prisma.user.findUniqueOrThrow({ where: { phone: 'kiosk:demo' } });
  await centre(demoOrg, demoDesk.id, { visits: 40, prefix: 'DM-', ratePoisha: 30_000, careAreas: ['general', 'skin', 'stomach', 'mind'], patients: 10 });

  // People who shop and book for themselves.
  const medicines = await prisma.medicine.findMany({ where: { manufacturer: 'Demo Pharma' }, orderBy: { slug: 'asc' } });
  const zones = await prisma.zone.findMany({ where: { name: { in: ['Daffodil Smart City', 'Ashulia', 'Dhanmondi'] } }, orderBy: { name: 'asc' } });
  const riders = [];
  riders.push(await prisma.user.findUniqueOrThrow({ where: { phone: phone(2) } }));
  for (const [i, name] of ['Shafiq Rider', 'Mizan Rider'].entries()) {
    riders.push(await prisma.user.upsert({ where: { phone: phone(300 + i) }, update: {}, create: { phone: phone(300 + i), name, role: 'RIDER', passwordHash } }));
  }
  for (let i = 0; i < 7; i++) {
    const [name, sex] = people[i]!;
    const number = i === 6 ? phone(4) : phone(400 + i); // the last one is Demo Customer, from seed.ts
    const user = await prisma.user.upsert({ where: { phone: number }, update: {}, create: { phone: number, name, role: 'CUSTOMER', passwordHash } });
    if (await prisma.address.count({ where: { userId: user.id } })) continue;
    const zone = zones[i % zones.length]!;
    const address = await prisma.address.create({ data: { userId: user.id, label: 'Home', line: `House ${between(2, 60)}, Road ${between(1, 14)}`, phone: user.phone, zoneId: zone.id } });
    await prisma.patientProfile.create({ data: { userId: user.id, sex, dateOfBirth: new Date(Date.UTC(between(1978, 2003), between(0, 11), between(1, 28))), bloodGroup: pick(['A+', 'B+', 'O+', 'AB+']) } });

    for (let k = 0; k < 6; k++) {
      // Two of the six visits are with Dr. Demo Rahman, so that portal has patients who came back.
      const d = k % 3 === 2 ? { id: demoDoctor.id, area: 'general' as const, fee: 50_000 } : doctorIds[(i * 2 + k) % doctorIds.length]!;
      await visit({
        code: `DEMO-C${i + 1}-${k + 1}`, doctorId: d.id, customerId: user.id, startsAt: at(3 + k * 12 + i, 17 * 60 + i * 20 + k), area: d.area, fee: d.fee,
        kind: 'SCHEDULED', age: between(20, 48), sex, patientPhone: user.phone,
      });
    }
    for (let k = 0; k < 5; k++) {
      // The newest orders are still on their way through the pharmacy; the rest are delivered.
      const path = ['PLACED', 'CONFIRMED', 'PACKED', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;
      const reached = k === 0 ? i % 5 : 5;
      const daysAgo = k === 0 ? 0 : k * 6 + i;
      // Today's orders were placed in the last few hours, never later than now.
      const createdAt = k === 0 ? new Date(now.getTime() - (i + 1) * 25 * 60_000) : at(daysAgo, 10 * 60 + i * 31);
      const lines = [0, 1, 2].slice(0, between(1, 3)).map((n) => ({ m: medicines[(i * 3 + k * 2 + n) % medicines.length]!, qty: between(1, 3) }));
      const subtotalPoisha = lines.reduce((t, l) => t + l.m.pricePoisha * l.qty, 0);
      const rider = reached >= 3 ? riders[(i + k) % riders.length]! : null;
      const deliveredAt = reached === 5 ? new Date(createdAt.getTime() + between(90, 300) * 60_000) : null;
      const totalPoisha = subtotalPoisha + zone.deliveryFeePoisha;
      const order = await prisma.order.create({
        data: {
          code: `DEMO-O${i + 1}-${k + 1}`, customerId: user.id, type: 'NORMAL', status: path[reached]!, createdAt, promisedBy: new Date(createdAt.getTime() + 8 * 3_600_000),
          addressSnapshot: { label: address.label, line: address.line, phone: address.phone, zone: zone.name, notes: null, lat: null, lng: null }, zoneId: zone.id,
          subtotalPoisha, deliveryFeePoisha: zone.deliveryFeePoisha, emergencyFeePoisha: 0, totalPoisha, riderPayoutPoisha: 3000, paymentMethod: 'COD',
          paymentStatus: deliveredAt ? 'PAID' : 'UNPAID', riderId: rider?.id ?? null, riderAcceptedAt: reached >= 4 ? createdAt : null, deliveredAt,
          idempotencyKey: `demo-${i}-${k}`,
          items: { create: lines.map((l) => ({ medicineId: l.m.id, nameSnapshot: `${l.m.name} ${l.m.strength}`.trim(), unitPricePoisha: l.m.pricePoisha, qty: l.qty })) },
          events: { create: path.slice(0, reached + 1).map((toStatus, n) => ({ toStatus, fromStatus: n ? path[n - 1]! : null, createdAt: new Date(createdAt.getTime() + n * 15 * 60_000) })) },
        },
      });
      if (deliveredAt && rider) {
        await prisma.riderLedgerEntry.createMany({
          data: [
            { riderId: rider.id, orderId: order.id, type: 'EARNING', amountPoisha: 3000, createdAt: deliveredAt },
            { riderId: rider.id, orderId: order.id, type: 'COD_COLLECTED', amountPoisha: totalPoisha, createdAt: deliveredAt },
          ],
        });
      }
    }
  }
}
