import {handleCapportRequest} from '@/lib/network/capport';
import { withSourceRateLimit } from '@/lib/request-rate-limit';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export const revalidate=0;
async function handleGET(request:Request):Promise<Response>{return handleCapportRequest(request);}
export const GET = withSourceRateLimit('portalRead', handleGET);
