import {describe,it,expect} from 'vitest';
import {NextRequest} from 'next/server';
import {portalConnectionPending} from '../src/lib/network/portal-connection-pending';

describe('captive connection progress without JavaScript',()=>{
 it('shows branded estimated progress while keeping bounded automatic checks',async()=>{
  const response=portalConnectionPending(new NextRequest('https://wifi.nxbctqg.net/api/connect?portalSessionId=test'));
  const html=await response.text();
  expect(response.status).toBe(202);
  expect(html).toContain('Powered by NXBCTQGST');
  expect(html).toContain('role="progressbar"');
  expect(html).toContain('prefers-reduced-motion');
  expect(html).toContain('http-equiv="refresh"');
  expect(html).not.toContain('aria-valuenow');
  expect(html).not.toContain('Tiến trình ước tính');
  expect(html).not.toContain('<script');
 });
 it('stops showing busy progress when the verification deadline expires',async()=>{
  const response=portalConnectionPending(new NextRequest('https://wifi.nxbctqg.net/api/connect?_wifiRetry=45'));
  const html=await response.text();
  expect(response.status).toBe(408);
  expect(html).not.toContain('role="progressbar"');
  expect(html).not.toContain('http-equiv="refresh"');
  expect(html).toContain('Mở lại trang kết nối');
 });
});

import {portalProgressPercent} from '../src/lib/portal-progress';
it('keeps estimated progress monotonic and below completion until authorization',()=>{for(const phase of ['loading','connecting'] as const){const values=[0,1000,10000,60000,999999].map(n=>portalProgressPercent(n,phase));expect(values).toEqual([...values].sort((a,b)=>a-b));expect(Math.max(...values)).toBeLessThan(100);}});
