'use client';

import { haptic, Icon, say, T, useLang } from '@albarakah/ui';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

/** A photo or PDF of a paper prescription, stored privately; `key` goes with the order. */
export function useRxUpload() {
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState('');
  const [key, setKey] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function pick(f: File) {
    setError('');
    if (f.size > 8 * 1024 * 1024) return setError('That file is over 8 MB. Please choose a smaller one.');
    setFile(f);
    setPreview(f.type.startsWith('image/') ? URL.createObjectURL(f) : '');
    setKey('');
    setUploading(true);
    try {
      const up = await api.post<{ key: string; url: string }>('/prescriptions/upload-url', { contentType: f.type });
      const put = await fetch(up.url, { method: 'PUT', headers: { 'content-type': f.type }, body: f });
      if (!put.ok) throw new Error('The photo did not upload. Please try again.');
      setKey(up.key);
      haptic('success');
    } catch (err) {
      setError(err instanceof TypeError ? 'The photo did not upload. Check your connection and try again.' : (err as Error).message);
      setFile(undefined);
      setPreview('');
    } finally {
      setUploading(false);
    }
  }
  return { file, preview, key, uploading, error, pick };
}

export function RxUpload({ up, title = say('Add a photo or file') }: { up: ReturnType<typeof useRxUpload>; title?: string }) {
  useLang();
  return (
    <>
      <label className={`rx-drop${up.file ? ' has' : ''}${up.uploading ? ' busy' : ''}`}>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          disabled={up.uploading}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void up.pick(f);
          }}
        />
        {up.preview ? <img src={up.preview} alt={say('Your prescription')} /> : <span className="rx-glyph" aria-hidden="true"><Icon name="rx" size={30} /></span>}
        <span className="rx-drop-text" aria-live="polite">
          <strong>{up.uploading ? <T>Uploading…</T> : up.key ? <T>Prescription added</T> : <T>{title}</T>}</strong>
          <span className="muted small">{up.key ? <T>Tap to replace it</T> : say('JPEG, PNG, WebP or PDF, up to 8\u00a0MB')}</span>
        </span>
        {up.key ? <span className="rx-ok" aria-hidden="true"><Icon name="check" size={16} /></span> : null}
      </label>
      {up.error ? <p className="error" role="alert">{up.error}</p> : null}
    </>
  );
}
