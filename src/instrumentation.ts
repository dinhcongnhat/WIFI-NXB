export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (process.env.MONITOR_PROCESS_ENABLED !== 'false') {
      const { startProcessSampler, startAppLogCapture } = await import('@/lib/monitor/process');
      startProcessSampler();
      startAppLogCapture();
    }
    // In production/docker, backend runs with APP_SERVER_MODE=backend
    // In single instance mode or when APP_SERVER_MODE is backend, start the background worker
    if (!process.env.APP_SERVER_MODE || process.env.APP_SERVER_MODE === 'backend') {
      const { startAttendanceWorker } = await import('@/lib/attendance/worker');
      startAttendanceWorker(3000);
      const {startMeetingWifiWorker}=await import('@/lib/attendance/meeting-wifi-worker');
      startMeetingWifiWorker(5000);
      const {startMeetingApBalancer}=await import('@/lib/attendance/meeting-ap-balancer');
      startMeetingApBalancer(20000);
      const { startMonitorCollectorWorker } = await import('@/lib/monitor/worker');
      startMonitorCollectorWorker(30000);
      const { startCampaignHotspotWorker } = await import('@/lib/network/campaign-hotspot-worker');
      startCampaignHotspotWorker(15000);
      const {startPortalGrantWorker}=await import('@/lib/network/portal-grant-worker');
      startPortalGrantWorker(1000);
      const { startCampaignSessionWorker } = await import('@/lib/network/campaign-session-worker');
      startCampaignSessionWorker(5000);
      const {startGuestPulseRecovery}=await import('@/lib/network/unifi-guest-pulse');
      const {resolveConnection}=await import('@/lib/network/connections');
      const {hotspotClient}=await import('@/lib/network/campaign-hotspot');
      startGuestPulseRecovery(async(connectionId,site)=>{
        const connection=await resolveConnection('UNIFI',undefined,connectionId);
        return hotspotClient(connection,site);
      });
      const {startCampaignRoamingWorker}=await import('@/lib/network/campaign-roaming-worker');
      startCampaignRoamingWorker(2000);
      const {startCampaignPrewarmWorker}=await import('@/lib/network/campaign-prewarm-worker');
      startCampaignPrewarmWorker(2000);
      const {startUnifiExemptWorker}=await import('@/lib/network/unifi-exempt-worker');
      startUnifiExemptWorker(3000);
      const {startGatewaySessionWorker}=await import('@/lib/network/hotspot-gateway-sessions');
      startGatewaySessionWorker(5000);
      const {startAdminLifecycleWorker}=await import('@/lib/admin-lifecycle');
      startAdminLifecycleWorker();
    }
  }
}
