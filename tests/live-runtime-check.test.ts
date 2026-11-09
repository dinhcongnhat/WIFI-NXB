import { describe, it } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as portalApi } from '@/app/api/portal/route';
import { nextFlowScreen } from '@/components/renderer/flow-runtime';
import { toDocument } from '@/lib/template-document';

describe('portal API live requests', () => {
  it('tests all urls', async () => {
    const urls = [
      'http://localhost/api/portal',
      'http://localhost/api/portal?ssid=WIFI+PH%C3%92NG+H%E1%BB%8CP',
      'http://localhost/api/portal?ssid=WIFI+PH%C3%92NG+H%E1%BB%8CP&mac=aa:bb:cc:dd:ee:ff',
      'http://localhost/api/portal?ssid=WIFI+PH%C3%92NG+H%E1%BB%8CP&mac=aa:bb:cc:dd:ee:ff&unifiSite=default',
      'http://localhost/api/portal?ssid=WIFI+PH%C3%92NG+H%E1%BB%8CP&mac=aa:bb:cc:dd:ee:ff&unifiSite=default&apMac=a4:f8:ff:32:b4:b7',
    ];

    for (const url of urls) {
      const req = new NextRequest(url);
      const res = await portalApi(req);
      const json = await res.json();
      let screen = 'N/A';
      if (json.success) {
        const doc = toDocument(json.data.layout);
        screen = nextFlowScreen(doc.variants.mobile, [], json.data.attendanceSession ? {
          session: json.data.attendanceSession,
          isAlreadyRegistered: !!json.data.isAlreadyRegistered,
        } : undefined);
      }
      process.stderr.write(`\nURL: ${url}\n  Status: ${res.status}\n  Success: ${json.success}\n  AttendanceSession: ${json.data?.attendanceSession?.name}\n  EffectiveTemplateId: ${json.data?.effectiveTemplateId}\n  Screen: ${screen}\n`);
    }
  });
});
