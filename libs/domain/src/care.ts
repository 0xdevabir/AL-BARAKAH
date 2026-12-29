/**
 * The care areas a patient picks from in the "see a doctor now" triage. Each maps to the kind of doctor
 * who should see the request first; `keywords` match against a doctor's free-text specialty.
 */
export const CARE_AREAS = [
  {
    key: 'general', label: 'General illness', bn: 'সাধারণ অসুখ', find: 'jor jwor thanda kashi matha betha durbol bomi shordi', hint: 'Fever, cold, cough, headache, weakness', specialty: 'General Physician',
    keywords: ['general', 'medicine', 'physician', 'family', 'gp', 'internal'],
    symptoms: ['Fever', 'Cold or flu', 'Cough', 'Sore throat', 'Headache', 'Body ache', 'Weakness', 'Vomiting', 'Loose motion', 'Dizziness'],
  },
  {
    key: 'child', label: 'Child health', bn: 'শিশুর স্বাস্থ্য', find: 'শিশু বাচ্চা shishu baccha bacha', hint: 'A baby or child under 13', specialty: 'Pediatrics',
    keywords: ['pediatric', 'paediatric', 'child', 'neonat'],
    symptoms: ['Fever', 'Cough or cold', 'Not feeding well', 'Vomiting', 'Loose motion', 'Rash', 'Ear pain', 'Crying a lot'],
  },
  {
    key: 'women', label: "Women's health", bn: 'নারী স্বাস্থ্য', find: 'মহিলা গর্ভবতী মাসিক গাইনি mohila masik gorbhoboti gaini', hint: 'Periods, pregnancy, gynae problems', specialty: 'Gynecology & Obstetrics',
    keywords: ['gyn', 'gynae', 'obstet', 'women'],
    symptoms: ['Irregular periods', 'Painful periods', 'Pregnancy question', 'White discharge', 'Lower belly pain', 'Burning urine', 'Breast concern'],
  },
  {
    key: 'skin', label: 'Skin & hair', bn: 'ত্বক ও চুল', find: 'চর্ম চামড়া ব্রণ chormo chamra chulkani allergy bron chul', hint: 'Rash, itching, acne, hair fall', specialty: 'Dermatology',
    keywords: ['derma', 'skin', 'venereo'],
    symptoms: ['Rash', 'Itching', 'Acne', 'Fungal infection', 'Hair fall', 'Allergy or hives', 'Burn or wound'],
  },
  {
    key: 'stomach', label: 'Stomach & digestion', bn: 'পেট ও হজম', find: 'গ্যাস্ট্রিক গ্যাস gastric pet betha gas hojom', hint: 'Gastric, acidity, belly pain', specialty: 'Gastroenterology',
    keywords: ['gastro', 'hepato', 'liver', 'digest'],
    symptoms: ['Acidity or gastric', 'Belly pain', 'Constipation', 'Loose motion', 'Bloating', 'Vomiting', 'Jaundice'],
  },
  {
    key: 'breathing', label: 'Lungs & breathing', bn: 'ফুসফুস ও শ্বাস', find: 'হাঁপানি শ্বাসকষ্ট hapani shaskosto kashi', hint: 'Asthma, long cough, chest tightness', specialty: 'Respiratory Medicine',
    keywords: ['chest', 'respir', 'pulmon', 'lung', 'asthma'],
    symptoms: ['Long cough', 'Wheezing', 'Asthma', 'Chest tightness', 'Phlegm', 'Short of breath on effort'],
  },
  {
    key: 'heart', label: 'Heart & blood pressure', bn: 'হার্ট ও প্রেশার', find: 'হৃদরোগ বুক ধড়ফড় রক্তচাপ pressure heart rog', hint: 'BP, palpitations, cholesterol', specialty: 'Cardiology',
    keywords: ['cardio', 'heart'],
    symptoms: ['High blood pressure', 'Low blood pressure', 'Palpitations', 'Swollen feet', 'Cholesterol', 'Report review'],
  },
  {
    key: 'diabetes', label: 'Diabetes & hormones', bn: 'ডায়াবেটিস ও হরমোন', find: 'সুগার থাইরয়েড sugar thyroid', hint: 'Sugar, thyroid, weight', specialty: 'Endocrinology',
    keywords: ['endocrin', 'diabet', 'hormone', 'thyroid'],
    symptoms: ['High sugar', 'Low sugar', 'Thyroid', 'Weight gain', 'Weight loss', 'Report review'],
  },
  {
    key: 'bones', label: 'Bones, joints & back', bn: 'হাড়, জয়েন্ট ও কোমর', find: 'কোমর ব্যথা হাঁটু komor betha hatu har', hint: 'Joint pain, back pain, sprain', specialty: 'Orthopedics',
    keywords: ['ortho', 'rheuma', 'physical medicine', 'physio', 'bone'],
    symptoms: ['Back pain', 'Neck pain', 'Knee pain', 'Joint swelling', 'Sprain', 'Sports injury'],
  },
  {
    key: 'ent', label: 'Ear, nose & throat', bn: 'নাক, কান ও গলা', find: 'nak kan gola tonsil', hint: 'Ear pain, sinus, tonsils', specialty: 'ENT',
    keywords: ['ent', 'otolaryn', 'ear', 'nose', 'throat'],
    symptoms: ['Ear pain', 'Blocked nose', 'Sinus', 'Tonsils', 'Hoarse voice', 'Nose bleed'],
  },
  {
    key: 'eye', label: 'Eyes', bn: 'চোখ', find: 'chokh', hint: 'Red eye, itching, blurred vision', specialty: 'Ophthalmology',
    keywords: ['ophthal', 'eye'],
    symptoms: ['Red eye', 'Itchy eye', 'Watering', 'Blurred vision', 'Eye pain', 'Something in the eye'],
  },
  {
    key: 'mind', label: 'Mind & sleep', bn: 'মন ও ঘুম', find: 'মানসিক দুশ্চিন্তা ঘুম manoshik ghum tension chinta', hint: 'Stress, anxiety, low mood, sleep', specialty: 'Psychiatry',
    keywords: ['psychiat', 'mental', 'psycholog'],
    symptoms: ['Stress', 'Anxiety', 'Low mood', 'Cannot sleep', 'Exam pressure', 'Panic'],
  },
] as const;

export type CareAreaKey = (typeof CARE_AREAS)[number]['key'];
export const CARE_AREA_KEYS = CARE_AREAS.map((a) => a.key) as [CareAreaKey, ...CareAreaKey[]];
export const careArea = (key: string | null | undefined) => CARE_AREAS.find((a) => a.key === key) ?? CARE_AREAS[0];

/** What a patient reads next to the English. The English is what is saved and what the doctor sees. */
export const SYMPTOM_BN: Record<string, string> = {
  'Fever': 'জ্বর',
  'Cold or flu': 'সর্দি বা ফ্লু',
  'Cough': 'কাশি',
  'Sore throat': 'গলা ব্যথা',
  'Headache': 'মাথাব্যথা',
  'Body ache': 'শরীর ব্যথা',
  'Weakness': 'দুর্বলতা',
  'Vomiting': 'বমি',
  'Loose motion': 'পাতলা পায়খানা',
  'Dizziness': 'মাথা ঘোরা',
  'Cough or cold': 'সর্দি-কাশি',
  'Not feeding well': 'ঠিকমতো খাচ্ছে না',
  'Rash': 'র‍্যাশ',
  'Ear pain': 'কানে ব্যথা',
  'Crying a lot': 'খুব কাঁদছে',
  'Irregular periods': 'অনিয়মিত মাসিক',
  'Painful periods': 'মাসিকে ব্যথা',
  'Pregnancy question': 'গর্ভাবস্থার প্রশ্ন',
  'White discharge': 'সাদা স্রাব',
  'Lower belly pain': 'তলপেটে ব্যথা',
  'Burning urine': 'প্রস্রাবে জ্বালা',
  'Breast concern': 'স্তনের সমস্যা',
  'Itching': 'চুলকানি',
  'Acne': 'ব্রণ',
  'Fungal infection': 'দাদ বা ছত্রাক',
  'Hair fall': 'চুল পড়া',
  'Allergy or hives': 'অ্যালার্জি',
  'Burn or wound': 'পোড়া বা ক্ষত',
  'Acidity or gastric': 'গ্যাস্ট্রিক',
  'Belly pain': 'পেটব্যথা',
  'Constipation': 'কোষ্ঠকাঠিন্য',
  'Bloating': 'পেট ফাঁপা',
  'Jaundice': 'জন্ডিস',
  'Long cough': 'অনেক দিনের কাশি',
  'Wheezing': 'শ্বাসে শোঁ শোঁ শব্দ',
  'Asthma': 'হাঁপানি',
  'Chest tightness': 'বুকে চাপ',
  'Phlegm': 'কফ',
  'Short of breath on effort': 'পরিশ্রমে শ্বাসকষ্ট',
  'High blood pressure': 'উচ্চ রক্তচাপ',
  'Low blood pressure': 'নিম্ন রক্তচাপ',
  'Palpitations': 'বুক ধড়ফড়',
  'Swollen feet': 'পা ফোলা',
  'Cholesterol': 'কোলেস্টেরল',
  'Report review': 'রিপোর্ট দেখানো',
  'High sugar': 'সুগার বেশি',
  'Low sugar': 'সুগার কম',
  'Thyroid': 'থাইরয়েড',
  'Weight gain': 'ওজন বাড়া',
  'Weight loss': 'ওজন কমা',
  'Back pain': 'কোমর বা পিঠে ব্যথা',
  'Neck pain': 'ঘাড়ে ব্যথা',
  'Knee pain': 'হাঁটুতে ব্যথা',
  'Joint swelling': 'জয়েন্ট ফোলা',
  'Sprain': 'মচকে যাওয়া',
  'Sports injury': 'খেলায় আঘাত',
  'Blocked nose': 'নাক বন্ধ',
  'Sinus': 'সাইনাস',
  'Tonsils': 'টনসিল',
  'Hoarse voice': 'গলা বসা',
  'Nose bleed': 'নাক দিয়ে রক্ত',
  'Red eye': 'চোখ লাল',
  'Itchy eye': 'চোখ চুলকানো',
  'Watering': 'চোখ দিয়ে পানি',
  'Blurred vision': 'ঝাপসা দেখা',
  'Eye pain': 'চোখে ব্যথা',
  'Something in the eye': 'চোখে কিছু পড়েছে',
  'Stress': 'মানসিক চাপ',
  'Anxiety': 'দুশ্চিন্তা',
  'Low mood': 'মন খারাপ',
  'Cannot sleep': 'ঘুম হয় না',
  'Exam pressure': 'পরীক্ষার চাপ',
  'Panic': 'হঠাৎ আতঙ্ক',
};

export const RED_FLAG_BN: Record<string, string> = {
  'Chest pain or pressure': 'বুকে ব্যথা বা চাপ', 'Severe difficulty breathing': 'খুব শ্বাসকষ্ট', 'Fainted or confused': 'অজ্ঞান বা এলোমেলো কথা',
  'Fits or seizure': 'খিঁচুনি', 'Heavy bleeding': 'অনেক রক্তপাত', 'Weakness on one side or slurred speech': 'শরীরের এক পাশ অবশ বা কথা জড়ানো',
  'Thoughts of self-harm': 'নিজের ক্ষতি করার চিন্তা', 'Poisoning or overdose': 'বিষক্রিয়া বা বেশি ওষুধ খাওয়া',
};

/** Lower case, and one spelling for Bangla letters that can be typed in two ways. */
export const searchText = (s: string) => s.normalize('NFC').toLowerCase();
const AREA_TEXT = CARE_AREAS.map((a) => ({
  key: a.key as CareAreaKey,
  text: ' ' + searchText([a.label, a.bn, a.hint, a.specialty, a.find, ...a.symptoms, ...a.symptoms.map((s) => SYMPTOM_BN[s] ?? '')].join(' ')).replace(/[\s,&()/-]+/g, ' '),
}));
/** The care areas that fit what someone typed: a symptom or a kind of doctor, in English, in Bangla or in Bangla typed with English letters. */
export function findAreas(typed: string): CareAreaKey[] {
  const term = searchText(typed.trim());
  // From the start of a word, so "har" (bone) is not found inside "discharge".
  return term.length < 2 ? [] : AREA_TEXT.filter((a) => a.text.includes(` ${term}`)).map((a) => a.key);
}

/** Signs that need a hospital, not a video call. The patient is warned before paying. */
export const RED_FLAGS = [
  'Chest pain or pressure',
  'Severe difficulty breathing',
  'Fainted or confused',
  'Fits or seizure',
  'Heavy bleeding',
  'Weakness on one side or slurred speech',
  'Thoughts of self-harm',
  'Poisoning or overdose',
] as const;

/** What the patient answered in the "see a doctor now" steps. Validated by triageSchema in contracts. */
export interface Triage {
  forWhom: 'SELF' | 'OTHER';
  age: number;
  sex: 'MALE' | 'FEMALE' | 'OTHER';
  area: CareAreaKey;
  symptoms: string[];
  duration: 'TODAY' | 'DAYS' | 'WEEK' | 'LONGER';
  severity: 'MILD' | 'MODERATE' | 'SEVERE';
  redFlags: string[];
}

export const DURATION_LABEL: Record<Triage['duration'], string> = {
  TODAY: 'Since today', DAYS: '1-3 days', WEEK: 'About a week', LONGER: 'More than a week',
};
export const SEVERITY_LABEL: Record<Triage['severity'], string> = { MILD: 'Mild', MODERATE: 'Moderate', SEVERE: 'Severe' };

/** The care area to route to: a young child goes to a child doctor whatever the complaint, except eyes, skin and ENT. */
export function routeArea(t: Pick<Triage, 'age' | 'area'>): CareAreaKey {
  if (t.age < 13 && !['skin', 'eye', 'ent', 'child'].includes(t.area)) return 'child';
  return t.area;
}

/**
 * Whether a doctor suits a request. General requests suit general doctors and duty interns; a specialist
 * area suits doctors whose specialty mentions it. Requests nobody picks up are widened to all live doctors.
 */
export function doctorSuits(doctor: { specialty: string; tier: string }, area: string | null | undefined): boolean {
  const a = careArea(area);
  const spec = doctor.specialty.toLowerCase();
  const matches = a.keywords.some((k) => (k.length <= 3 ? new RegExp(`\\b${k}\\b`).test(spec) : spec.includes(k)));
  if (a.key === 'general') return matches || doctor.tier === 'INTERN';
  return matches;
}

/** A one-paragraph summary a doctor can read in five seconds. */
export function triageSummary(t: Triage): string {
  const who = `${t.forWhom === 'SELF' ? 'Self' : 'For someone else'}, ${t.age} y, ${t.sex.toLowerCase()}`;
  const parts = [
    `${careArea(t.area).label}: ${t.symptoms.length ? t.symptoms.join(', ') : 'no symptoms picked'}`,
    `${DURATION_LABEL[t.duration]}, ${SEVERITY_LABEL[t.severity]}`,
    who,
  ];
  if (t.redFlags.length) parts.push(`RED FLAGS: ${t.redFlags.join(', ')}`);
  return parts.join('. ');
}

export const AREA_BN: Record<string, string> = Object.fromEntries(CARE_AREAS.map((a) => [a.label, a.bn]));
