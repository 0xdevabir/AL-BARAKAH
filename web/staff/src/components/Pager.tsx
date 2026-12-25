/** Previous and next under a long list. Shown only when there is somewhere to go. */
export function Pager({ page, more, onChange, back = 'Previous', on = 'Next' }: {
  page: number; more: boolean; onChange: (page: number) => void; back?: string; on?: string;
}) {
  if (page === 1 && !more) return null;
  const go = (to: number) => {
    onChange(to);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  return (
    <div className="row between" style={{ marginTop: 14 }}>
      <button type="button" className="btn small" disabled={page === 1} onClick={() => go(page - 1)}>{back}</button>
      <span className="muted small">Page {page}</span>
      <button type="button" className="btn small" disabled={!more} onClick={() => go(page + 1)}>{on}</button>
    </div>
  );
}
