import {hasTrafficMeasurement,nonNegativeNumber,sampleTraffic,unifiCounters,unifiUplinkCounters,type TrafficSample} from './traffic';
type Row=Record<string,any>;
export function controllerSampleAt(row:Row,fallback:string){const value=nonNegativeNumber(row.last_seen??row.lastSeen);return value&&value>=1e9?new Date(value>1e12?value:value*1000).toISOString():fallback;}
/** Match AP rates and cumulative bytes to one interface; never substitute a client sum. */
export function unifiApTraffic(row:Row,collectedAt:string):TrafficSample {
 const uplink=row.uplink||{},wired=hasTrafficMeasurement(unifiUplinkCounters(uplink));
 const counters=wired?unifiUplinkCounters(uplink,row.state===0||row.status==='offline'):unifiCounters(row);
 const sampledAt=controllerSampleAt(!wired&&row.stat?.ap?.time?{last_seen:row.stat.ap.time}:row,collectedAt);
 const sample={...sampleTraffic(counters,wired?`UniFi · AP uplink ${uplink.name||''}`.trim():'UniFi · AP WiFi',sampledAt),scope:wired?'ap-uplink' as const:'ap-wireless' as const,collectedAt};
 if(Date.parse(collectedAt)-Date.parse(sampledAt)>90000){sample.downloadBps=null;sample.uploadBps=null;sample.reason='stale-sample';}
 return sample;
}
export function unifiApMetadata(row:Row){
 const config=row.radioTable||row.radio_table||[],stats=row.radio_table_stats||[];
 const radios=config.map((r:Row)=>({...r,...stats.find((s:Row)=>s.radio===r.radio||!!s.name&&s.name===r.name)}));
 for(const r of stats)if(!radios.some((s:Row)=>s.radio===r.radio||!!s.name&&s.name===r.name))radios.push(r);
 return {provider:'unifi',controllerId:row._id||row.deviceId,hostname:row.hostname,alias:row.name,vendor:row.vendor||'Ubiquiti',adopted:row.adopted,state:row.state,lastSeen:row.last_seen,radioTable:radios,radioStats:stats,vapTable:row.vapTable||row.vap_table||[],cpuUsage:nonNegativeNumber(row.cpuUsage??row.cpu_usage??row['system-stats']?.cpu??row.system_stats?.cpu),memUsage:nonNegativeNumber(row.memUsage??row.mem_usage??row['system-stats']?.mem??row.system_stats?.mem),memoryTotal:nonNegativeNumber(row.sys_stats?.mem_total),memoryUsed:nonNegativeNumber(row.sys_stats?.mem_used),rxPackets:row.rxPackets??row.rx_packets,txPackets:row.txPackets??row.tx_packets,txRetries:row.tx_retries,serial:row.serial||row.serialNumber,ethernet:row.ethernet_table||row.ethernet,sourceObservedAt:controllerSampleAt(row,new Date().toISOString())};
}
