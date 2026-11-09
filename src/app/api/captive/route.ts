import {handleCapportRequest} from '@/lib/network/capport';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export const revalidate=0;
export async function GET(request:Request):Promise<Response>{return handleCapportRequest(request);}
