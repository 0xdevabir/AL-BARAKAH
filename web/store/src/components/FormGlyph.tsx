/** What each kind of medicine looks like: a soft body shape under its outline. */
const SHAPES = {
  tablet: { body: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', line: 'M7.5 14.2l9-4.4' },
  capsule: { body: 'M6.2 17.8a4.6 4.6 0 0 1 0-6.5l5.1-5.1a4.6 4.6 0 0 1 6.5 6.5l-5.1 5.1a4.6 4.6 0 0 1-6.5 0z', line: 'M8.8 8.8l6.4 6.4' },
  bottle: { body: 'M9.5 3.5h5v3.3c1.6.8 2.5 2 2.5 3.8v8.4a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 19v-8.4c0-1.8.9-3 2.5-3.8z', line: 'M8.8 6.8h6.4M7 12h10M7 16.5h10' },
  syringe: { body: 'M6.5 13.5l7-7 4 4-7 7H6.5z', line: 'M4 20l2.5-2.5M15.5 8.5L19 5M17 3l4 4M10 10l1.6 1.6M12.5 7.5l1.6 1.6' },
  tube: { body: 'M7 4h10l-1.4 13H8.4z', line: 'M7 4h10M9.8 17h4.4v3.5H9.8zM8 8.5h8' },
  drop: { body: 'M12 3.5s6 6.4 6 10.6a6 6 0 0 1-12 0c0-4.2 6-10.6 6-10.6z', line: 'M9 14.5a3 3 0 0 0 3 3' },
  sachet: { body: 'M6 4h12v16H6z', line: 'M6 7h12M6 17h12M10 12h4' },
};

const KIND: [RegExp, keyof typeof SHAPES][] = [
  [/caps/i, 'capsule'],
  [/drop/i, 'drop'],
  [/syrup|susp|solution|elixir|liquid|spray|inhal/i, 'bottle'],
  [/inj|vial|infus|insulin/i, 'syringe'],
  [/cream|oint|gel|lotion|paste/i, 'tube'],
  [/powder|sachet|granul|saline/i, 'sachet'],
];

export function FormGlyph({ form }: { form: string }) {
  const kind = KIND.find(([re]) => re.test(form ?? ''))?.[1] ?? 'tablet';
  const s = SHAPES[kind];
  return (
    <span className="form-glyph" data-form={kind} aria-hidden="true">
      <svg viewBox="0 0 24 24"><path className="fg-body" d={s.body} /><path d={s.line} /></svg>
    </span>
  );
}
