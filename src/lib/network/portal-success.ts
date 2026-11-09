/** Called only after UniFi authorization and its live readback succeed. */
export function wifiConnectionSuccess(destination: string, request?:Request): Response {
  const target = new URL(destination);
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) throw new Error('Invalid connection destination');
  if(request?.headers.get('accept')?.includes('application/json'))return Response.json({success:true,data:{authorized:true,redirectUrl:target.toString()}},{headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
  return new Response(null, {
    status: 302,
    headers: {
      Location: target.toString(),
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
