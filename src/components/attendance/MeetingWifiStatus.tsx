import React from 'react';
import type {MeetingWifiStatusDto} from '@/types/attendance';
const labels:Record<MeetingWifiStatusDto['status'],string>={preparing:'Đang chờ xác nhận WiFi',applying:'Đang áp dụng WiFi',active:'WiFi đã sẵn sàng',restoring:'Đang khôi phục WiFi thường ngày',blocked:'WiFi cần kiểm tra',idle:'WiFi thường ngày'};
export function MeetingWifiStatus({status}:{status?:MeetingWifiStatusDto}){
 return <div role="status" className="attendance-muted"><strong>{labels[status?.status||'preparing']}</strong>{status?.message && <span> · {status.message}</span>}</div>;
}
