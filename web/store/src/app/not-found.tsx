import { Link, Lost, T } from '@albarakah/ui';

export default function NotFound() {
  return <Lost action={<><Link href="/doctors" className="btn primary"><T>See the doctors</T></Link><Link href="/search" className="btn"><T>Find a medicine</T></Link></>} />;
}
