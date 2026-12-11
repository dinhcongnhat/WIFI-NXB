import {NextRequest} from 'next/server';
import {handleVideoAdvertisement} from '@/lib/video-ad-route';
import { withSourceRateLimit } from '@/lib/request-rate-limit';
async function handlePOST(req:NextRequest){return handleVideoAdvertisement(req,false);}
export const POST = withSourceRateLimit('portalWrite', handlePOST);
