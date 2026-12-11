/**
 * Pins the SSH host key of adopted UniFi APs that have none yet (trust on first use).
 * Runtime and portal code never pins: it requires an existing pin (security audit F-2dea625176).
 * Run from a trusted network path when a new AP is adopted:
 *   tsx scripts/pin-ap-host-keys.ts            # list APs without a pin
 *   tsx scripts/pin-ap-host-keys.ts --apply    # pin them
 */
import {prisma} from '../src/lib/prisma';
import {resolveConnection} from '../src/lib/network/connections';
import {configuredHotspotSites,controllerRows,hotspotClient} from '../src/lib/network/campaign-hotspot';
import {pinManagedApHostKey} from '../src/lib/network/ap-ssh';
import {canonicalDeviceMac} from '../src/lib/network/unifi-exempt-policy';

const apply=process.argv.includes('--apply');

async function main(){
 const connection=await resolveConnection('UNIFI');
 for(const site of configuredHotspotSites(connection)){
  const client=hotspotClient(connection,site);
  const [devices,settings]=await Promise.all([client.siteRequest('stat/device').then(controllerRows),client.siteRequest('get/setting').then(controllerRows)]);
  const mgmt=settings.filter(row=>row.key==='mgmt');
  if(mgmt.length!==1)throw Error(`Site ${site}: management settings ambiguous`);
  const username=String(mgmt[0].x_ssh_username??mgmt[0].ssh_username??''),password=String(mgmt[0].x_ssh_password??mgmt[0].ssh_password??'');
  for(const ap of devices.filter(row=>row.type==='uap'&&row.state===1)){
   const apMac=canonicalDeviceMac(String(ap.mac));
   const key=`unifi:ap-host:${connection.id}:${site}:${apMac}`;
   if(await prisma.systemSetting.findUnique({where:{key}}))continue;
   if(!apply){console.log(`unpinned ${site} ${apMac} ${ap.ip} ${ap.name??''}`);continue;}
   try{await pinManagedApHostKey({connectionId:connection.id,site,apMac,host:String(ap.ip),username,password,deadlineMs:15000});console.log(`pinned ${site} ${apMac} ${ap.ip}`);}
   catch(error){console.error(`failed ${site} ${apMac} ${ap.ip}: ${error instanceof Error?error.message:error}`);process.exitCode=1;}
  }
 }
}
main().catch(error=>{console.error(error instanceof Error?error.message:error);process.exitCode=1;}).finally(()=>prisma.$disconnect());
