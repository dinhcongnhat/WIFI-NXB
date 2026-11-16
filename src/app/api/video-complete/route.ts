import {NextRequest} from 'next/server';
import {handleVideoAdvertisement} from '@/lib/video-ad-route';
export async function POST(req:NextRequest){return handleVideoAdvertisement(req,false);}
