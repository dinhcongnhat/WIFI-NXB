import {createElement} from 'react';
import {it,expect} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {MeetingWifiStatus} from '@/components/attendance/MeetingWifiStatus';
it('shows pending AP confirmation instead of WiFi ready for active DB sessions without status',()=>{const html=renderToStaticMarkup(createElement(MeetingWifiStatus,{status:undefined}));expect(html).toContain('Đang chờ xác nhận WiFi');expect(html).not.toContain('WiFi đã sẵn sàng');});
it('shows confirmed WiFi readiness and blocked diagnostics',()=>{expect(renderToStaticMarkup(createElement(MeetingWifiStatus,{status:{status:'active'}}))).toContain('WiFi phòng họp đã sẵn sàng');expect(renderToStaticMarkup(createElement(MeetingWifiStatus,{status:{status:'blocked',message:'AP unavailable'}}))).toContain('AP unavailable');});
