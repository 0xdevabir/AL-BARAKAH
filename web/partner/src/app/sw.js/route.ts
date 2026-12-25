import { pushWorkerResponse } from '@albarakah/ui/push-worker';

export const dynamic = 'force-static';
export const GET = () => pushWorkerResponse('/partner');
