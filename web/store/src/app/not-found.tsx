import { Link, Lost } from '@albarakah/ui';

export default function NotFound() {
  return <Lost action={<><Link href="/doctors" className="btn primary">See the doctors</Link><Link href="/search" className="btn">Find a medicine</Link></>} />;
}
