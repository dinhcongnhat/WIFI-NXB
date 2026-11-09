import {getUnifiClientFromRequest} from '@/lib/settings';
import {resolveConnection} from './connections';
import {redis} from '@/lib/redis';
import {buildUnifiTopology} from './topology';
import {sampleTopology,type TopologyTraffic} from './traffic-service';
import {recordId} from './paths';
import {AccessError} from '@/lib/api-access';
/** Selected-device read-through. No commands, adoption or forced provisioning. */
export async function unifiDeviceDetail(req:Request){
 const q=new URL(req.url).searchParams,mac=(q.get('mac')||'').toLowerCase();
 if(!/^([a-f0-9]{2}:){5}[a-f0-9]{2}$/.test(mac))throw new AccessError(400,'MAC thiết bị không hợp lệ');
 const connection=await resolveConnection('UNIFI',req),site=q.get('siteId')||String(connection.config.site||'default');
 if(!/^[\w-]+$/.test(site))throw new AccessError(400,'Site không hợp lệ');
 const client=await getUnifiClientFromRequest(req);await client.login();
 const raw=await client.getDevice(client.isOfficialApi()?recordId(q.get('deviceId')||mac):mac);
 if(!raw)throw new AccessError(404,'Thiết bị không còn tồn tại trên Controller');
 if((raw as any).adopted===false)throw new AccessError(404,'AP không thuộc quản lý của Controller đang chọn');
 if((raw.mac||raw.macAddress||'').toLowerCase()!==mac)throw new AccessError(502,'MAC trả về không khớp AP đang chọn');
 const observedAt=new Date().toISOString(),topology=buildUnifiTopology([raw],[],observedAt);
 const node=topology.nodes.find(n=>n.mac?.toLowerCase()===mac)!;
 const key=`unifi:device-detail:v1:${connection.id}:${site}:${mac}`;
 let previous:TopologyTraffic|undefined;
 try{const saved=await redis.get(key);if(saved)previous=JSON.parse(saved);}catch{}
 const sampled=sampleTopology(topology,previous);
 try{await redis.set(key,JSON.stringify(sampled),'EX',180);}catch{}
 node.meta={...node.meta,connectionId:connection.id,siteId:site,detailFetchedAt:observedAt};
 return {device:node,observedAt};
}
