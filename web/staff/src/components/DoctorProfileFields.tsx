'use client';

import { ApiError, DoctorPortrait, type DoctorPublic, toast, Icon } from '@albarakah/ui';
import { useRef, useState } from 'react';
import { api } from '@/lib/api';
import { message } from '@/lib/app';
import type { DoctorMe } from '@/lib/doctor';
import { PhotoCropper } from './PhotoCropper';

export const LANGUAGES = ['Bangla', 'English', 'Hindi', 'Urdu', 'Arabic', 'Sylheti', 'Chittagonian'];

/** Everything a doctor edits about how patients see them. Numbers stay strings while typing. */
export interface ProfileForm {
  name: string; photoUrl: string; qualifications: string; experienceYears: string; workplace: string;
  languages: string[]; bio: string; whatsapp: string;
}

export const formFrom = (me: DoctorMe): ProfileForm => ({
  name: me.user.name, photoUrl: me.photoUrl ?? '', qualifications: me.qualifications ?? '',
  experienceYears: me.experienceYears ? String(me.experienceYears) : '', workplace: me.workplace ?? '',
  languages: me.languages?.length ? me.languages : ['Bangla', 'English'], bio: me.bio ?? '',
  whatsapp: me.whatsapp ?? '',
});

export const bodyFrom = (f: ProfileForm) => ({
  name: f.name.trim(), photoUrl: f.photoUrl.trim(), qualifications: f.qualifications.trim(),
  experienceYears: Math.min(70, Math.max(0, Math.round(Number(f.experienceYears) || 0))), workplace: f.workplace.trim(),
  languages: f.languages, bio: f.bio.trim(), whatsapp: f.whatsapp.trim(),
});

export const sameForm = (a: ProfileForm, b: ProfileForm) => JSON.stringify(bodyFrom(a)) === JSON.stringify(bodyFrom(b));

/** What the store will show, built from the unsaved form so the preview is live. */
export const previewOf = (me: DoctorMe, f: ProfileForm, consultations = 0): DoctorPublic => ({
  id: me.id, name: f.name.trim(), specialty: me.specialty, bmdcNo: me.bmdcNo, channels: me.channels,
  bio: f.bio.trim(), photoUrl: f.photoUrl.trim(), qualifications: f.qualifications.trim(),
  experienceYears: Number(f.experienceYears) || 0, workplace: f.workplace.trim(), languages: f.languages, consultations,
});

export const phoneBad = (v: string) => !!v && !/^(\+?88)?01[3-9]\d{8}$/.test(v.replace(/[\s-]/g, ''));

type Set = <K extends keyof ProfileForm>(k: K, v: ProfileForm[K]) => void;

/**
 * The doctor's portrait, as patients see it. A chosen photo is positioned, shrunk to a small JPEG in the browser and sent
 * straight to storage; when uploads are off it asks for a link. `endpoint` signs the upload, `onChange` keeps the address.
 */
export function PhotoPicker({ id, name, photoUrl, endpoint = '/doctor/photo-upload', onChange }: {
  id: string; name: string; photoUrl: string; endpoint?: string; onChange: (url: string) => void | Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState<string | null>(null);

  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!f.type.startsWith('image/')) return toast('Choose a photo', 'bad');
    if (f.size > 30 * 1024 * 1024) return toast('Choose a photo under 30 MB', 'bad');
    setFile(f);
  }

  async function upload(photo: Blob) {
    try {
      const { url, publicUrl } = await api.post<{ url: string; publicUrl: string }>(endpoint, { contentType: 'image/jpeg' });
      const put = await fetch(url, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: photo }).catch(() => null);
      if (!put?.ok) throw new Error('The upload failed. Check the connection and try again.');
      await onChange(publicUrl);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'IMAGES_NOT_CONFIGURED') {
        setLink('');
        throw new Error('Photo uploads are not set up yet. Paste a link to the photo instead.');
      }
      throw new Error(message(err));
    }
  }

  const keep = (url: string) => void Promise.resolve(onChange(url)).then(() => setLink(null), (err) => toast(message(err), 'bad'));

  return (
    <div className="ob-photo">
      <button type="button" className="ob-photo-btn" onClick={() => input.current?.click()}>
        <span className="sr-only">{photoUrl ? 'Change photo' : 'Add a photo'}</span>
        <span className="ob-photo-face" aria-hidden="true"><DoctorPortrait key={photoUrl} d={{ id, name, photoUrl }} eager /></span>
        <span className="ob-photo-badge" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2l1.2-1.8h6.2L16.3 6h1.2A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5Z" /><circle cx="12" cy="12.3" r="3.3" /></svg>
        </span>
      </button>
      <input ref={input} type="file" accept="image/*" hidden onChange={pick} />
      <div className="ob-photo-side">
        <strong>{photoUrl ? 'Patients see this photo first' : 'Add a photo'}</strong>
        <p className="muted small">A clear face, plain background and good light. Patients are more likely to choose a doctor they can see.</p>
        <div className="ob-photo-acts">
          <button type="button" className="btn small" onClick={() => input.current?.click()}>{photoUrl ? 'Change' : 'Choose photo'}</button>
          {photoUrl ? <button type="button" className="btn small" onClick={() => keep('')}>Remove</button> : null}
          {link === null ? <button type="button" className="linkish" onClick={() => setLink('')}>Use a link</button> : null}
        </div>
      </div>
      {link !== null ? (
        <div className="ob-photo-link">
          <input className="input" inputMode="url" placeholder="https://…/photo.jpg" aria-label="Photo link" value={link} onChange={(e) => setLink(e.target.value)} />
          <button type="button" className="btn" disabled={!/^https:\/\/\S+\.\S+/.test(link.trim())} onClick={() => keep(link.trim())}>Use link</button>
        </div>
      ) : null}
      <PhotoCropper file={file} onDone={upload} onClose={() => setFile(null)} />
    </div>
  );
}

export function AboutFields({ f, set }: { f: ProfileForm; set: Set }) {
  const toggle = (l: string) => set('languages', f.languages.includes(l) ? f.languages.filter((x) => x !== l) : [...f.languages, l].slice(0, 8));
  return (
    <>
      <label className="field">
        <span>Name patients see</span>
        <input className="input" value={f.name} maxLength={80} autoComplete="name" placeholder="Dr. Ayesha Rahman" onChange={(e) => set('name', e.target.value)} />
      </label>
      <label className="field">
        <span>Qualifications</span>
        <input className="input" value={f.qualifications} maxLength={160} placeholder="MBBS, FCPS (Medicine)" onChange={(e) => set('qualifications', e.target.value)} />
      </label>
      <div className="ob-two">
        <label className="field">
          <span>Years of practice</span>
          <input className="input" inputMode="numeric" value={f.experienceYears} placeholder="8" onChange={(e) => set('experienceYears', e.target.value.replace(/\D/g, '').slice(0, 2))} />
        </label>
        <label className="field">
          <span>Hospital or clinic</span>
          <input className="input" value={f.workplace} maxLength={120} placeholder="Dhaka Medical College" onChange={(e) => set('workplace', e.target.value)} />
        </label>
      </div>
      <div className="field">
        <span>Languages you consult in</span>
        <div className="ob-langs" role="group" aria-label="Languages">
          {LANGUAGES.map((l) => (
            <button key={l} type="button" aria-pressed={f.languages.includes(l)} className={`ob-lang${f.languages.includes(l) ? ' on' : ''}`} onClick={() => toggle(l)}>
              {f.languages.includes(l) ? <Icon name="check" size={15} /> : null}{l}
            </button>
          ))}
        </div>
      </div>
      <label className="field">
        <span>About you</span>
        <textarea className="input" rows={5} maxLength={1000} value={f.bio} placeholder="What you treat, how you work with patients, anything that helps someone choose you." onChange={(e) => set('bio', e.target.value)} />
        <span className={`small ${f.bio.trim().length < 30 ? 'muted' : 'ok-text'}`}>
          {f.bio.trim().length < 30 ? `${30 - f.bio.trim().length} more characters to go` : 'Good length'}, {f.bio.length} of 1000
        </span>
      </label>
    </>
  );
}

export function CallFields({ me, f, set }: { me: DoctorMe; f: ProfileForm; set: Set }) {
  return (
    <>
      {me.channels.includes('GOOGLE_MEET') ? (
        <div className="notice">
          <strong>Video and audio calls inside BarakaBari</strong>
          <span className="muted small" style={{ display: 'block' }}>You ring patients from this portal and they answer in theirs. Nothing to set up: just allow the microphone the first time.</span>
        </div>
      ) : null}
      {me.channels.includes('WHATSAPP') ? (
        <label className="field">
          <span>WhatsApp number</span>
          <input className="input" inputMode="tel" placeholder="+8801XXXXXXXXX" value={f.whatsapp} onChange={(e) => set('whatsapp', e.target.value)} />
          {phoneBad(f.whatsapp) ? <span className="error small">Enter a Bangladeshi mobile number</span> : <span className="muted small">You call the patient from this number at the booked time.</span>}
        </label>
      ) : null}
    </>
  );
}
