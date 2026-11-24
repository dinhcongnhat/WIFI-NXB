import React from 'react';
import type {MeetingWifiStatusDto} from '@/types/attendance';
import {MeetingWifiPill} from './live/MeetingLive';
export function MeetingWifiStatus({status}:{status?:MeetingWifiStatusDto}){
 return <div role="status" style={{marginTop:6}}><MeetingWifiPill status={status}/></div>;
}
