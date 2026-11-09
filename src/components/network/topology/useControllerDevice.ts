'use client';
import {useCallback,useEffect,useState} from 'react';
import {networkFetch} from '../client';
import type {Device,HistoryPoint} from './model';
/** Abort old selections; never let an AP response populate another AP's drawer. */
export function useControllerDevice(scope:string,device:Device|undefined,enabled:boolean){
 const [result,setResult]=useState<{scope:string;device:Device}|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[revision,setRevision]=useState(0);
 const [history,setHistory]=useState<Record<string,HistoryPoint[]>>({});
 const refresh=useCallback(()=>setRevision(n=>n+1),[]);
 useEffect(()=>{setResult(null);setHistory({});},[scope]);
 const mac=device?.mac,id=device?.id,controllerId=device?.meta?.controllerId;
 useEffect(()=>{setResult(null);setError('');},[scope,id,mac,enabled]);
 useEffect(()=>{
  setLoading(false);
  if(!enabled||!mac||!id)return;
  let active=true,pending=false;const abort=new AbortController();
  const poll=async()=>{
   if(pending||document.hidden)return;pending=true;setLoading(true);
   try{const params=new URLSearchParams({mac,...(controllerId?{deviceId:String(controllerId)}:{})});const response=await networkFetch(`/api/unifi/devices/detail?${params}`,{signal:abort.signal,cache:'no-store'});const json=await response.json();if(!response.ok||!json.success)throw Error(json.error||'Không thể cập nhật AP từ Controller');const next=json.data?.device as Device;if(next?.id!==id||next.mac?.toLowerCase()!==mac.toLowerCase())throw Error('Thông tin Controller không khớp AP đang chọn');if(!active)return;setResult({scope,device:next});setError('');const t=next.traffic;if(t){const at=Date.parse(t.sampledAt);if(Number.isFinite(at))setHistory(before=>({...before,[id]:[...(before[id]||[]).filter(p=>p.at>at-900000&&p.at!==at),{at,download:t.downloadBps,upload:t.uploadBps}].slice(-180)}));}}
   catch(e){if(active&&!abort.signal.aborted)setError((e as Error).message);}finally{pending=false;if(active)setLoading(false);}
  };
  void poll();const timer=setInterval(()=>void poll(),5000);const visible=()=>{if(!document.hidden)void poll()};document.addEventListener('visibilitychange',visible);
  return()=>{active=false;abort.abort();clearInterval(timer);document.removeEventListener('visibilitychange',visible)};
 },[scope,id,mac,controllerId,enabled,revision]);
 return {device:result?.scope===scope&&result.device.id===id?result.device:undefined,history:id?history[id]:undefined,error,loading,refresh};
}
