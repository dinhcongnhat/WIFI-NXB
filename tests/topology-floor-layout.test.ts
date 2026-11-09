import {describe,it,expect} from 'vitest';
import {deviceFloor,buildNetworkLayout,filterNetworkTopology} from '@/components/network/topology/network-layout';
import type {Topology} from '@/lib/network/topology';
const at='2026-11-08T12:00:00Z';
const ap=(name:string,meta?:Record<string,unknown>)=>({id:name,name,type:'ap',meta});
const fixture=():Topology=>{const names=['HL - T8','603','PHÒNG HỌP 602','601','HL - T6','801','PHÒNG HỌP 802','AC LR','AP6.4'];return {nodes:[{id:'g',name:'Gateway',type:'gateway'},...names.map(n=>ap(n))],links:names.map(n=>({id:`g-${n}`,source:'g',target:n,type:'uplink',layer:'physical',evidence:'observed',observedAt:at})),observedAt:at,warnings:[]}};
describe('floor-based monitoring',()=>{
 it.each([['601','6'],['Phòng họp 1102','11'],['HL - T8','8'],['Hành lang tầng 10','10'],['AP6.4','6'],['WiFi P.1203','12'],['PHONG HOP 702','7']])('recognizes %s without using IP or subnet', (name,floor)=>expect(deviceFloor(ap(name))).toEqual({value:floor,inferred:true}));
 it('metadata wins and unrecognized names stay unknown',()=>{expect(deviceFloor(ap('601',{floor:'Tầng 8'}))).toEqual({value:'8',inferred:false});expect(deviceFloor({...ap('AC LR'),ip:'192.168.6.1'})).toBeNull();expect(deviceFloor(ap('U7 Pro'))).toBeNull();});
 it('separates floors, orders room numbers right to left and includes hallway/meeting APs',()=>{
 const g=fixture(),r=buildNetworkLayout(g,{expanded:new Set(),groupByFloor:true,columns:6});const by=new Map(r.nodes.map(n=>[n.id,n]));
 expect(by.get('601')!.position.y).toBe(by.get('PHÒNG HỌP 602')!.position.y);expect(by.get('601')!.position.x).toBeGreaterThan(by.get('PHÒNG HỌP 602')!.position.x);expect(by.get('PHÒNG HỌP 602')!.position.x).toBeGreaterThan(by.get('603')!.position.x);
 expect(by.get('HL - T6')!.position.y).toBe(by.get('601')!.position.y);expect(by.get('801')!.position.y).toBeGreaterThan(by.get('601')!.position.y);expect(by.get('AC LR')!.position.y).toBeGreaterThan(by.get('801')!.position.y);
 expect(r.nodes.flatMap(n=>n.data.floorSection?[n.data.floorSection.label]:[])).toEqual(expect.arrayContaining(['Tầng 6','Tầng 8','Chưa xác định tầng']));expect(r.edges.map(e=>e.id)).toEqual(g.links.map(e=>e.id));
 });
 it('uses the same floor detection for filters and keeps real parents',()=>{const r=filterNetworkTopology(fixture(),{floor:'6',status:'all'});expect(r.nodes.map(n=>n.id).sort()).toEqual(['g','601','PHÒNG HỌP 602','603','HL - T6','AP6.4'].sort());});
 it('groups floors across different uplinks, wraps each floor independently and reserves expanded clients',()=>{
 const g=fixture();g.nodes.push({id:'s',type:'switch',name:'Switch'}, {id:'c',type:'client',name:'Phone'});g.links.push({id:'gs',source:'g',target:'s',type:'uplink',layer:'physical',evidence:'observed',observedAt:at},{id:'wc',source:'601',target:'c',type:'wireless',layer:'physical',evidence:'observed',observedAt:at});g.links.find(e=>e.target==='603')!.source='s';
 const r=buildNetworkLayout(g,{expanded:new Set(['601']),groupByFloor:true,columns:4});const known=r.nodes.filter(n=>deviceFloor(n.data.device)?.value==='6');expect(new Set(known.map(n=>n.position.y)).size).toBe(2);
 for(const a of r.nodes)for(const b of r.nodes)if(a.id!==b.id)expect(a.position.x+Number(a.style?.width)<=b.position.x||b.position.x+Number(b.style?.width)<=a.position.x||a.position.y+Number(a.style?.height)<=b.position.y||b.position.y+Number(b.style?.height)<=a.position.y).toBe(true);
 for(const e of r.edges)expect(e.data?.routePoints?.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))).toBe(true);
 });
});

it("groups the current 73 AP inventory into floors 1–11 plus unknown and stays deterministic",()=>{
 const names=["PHÒNG HỌP 906", "T3 - 302", "HL - T6", "T5 - 507", "T4 - 403", "HL - T2", "T9 - 903 ", "PHÒNG HỌP 902", "T8 - 804", "T8 - 805 ", "T7 - 701", "T4 - 404", "T3-Bãi Xe", "T8 - 807", "T5 - 503", "T3 - 303", "T1 - Sảnh", "T2 - 203", "T4 - 405(Phòng họp)", "T5 - 506", "T5 - 502", "T2 - 205", "T7 - 703", "T3 - 305", "T8 - 801", "T5-501-2", "HL - T3", "T9 - 908", "Phòng họp 702", "T11-P.TrưngBày ", "PHÒNG HỌP T11 - 2", "T3 - 306", "PHÒNG HỌP 602", "PHÒNG HỌP 806", "T5 - 505", "T1 - Phòng sách", "T9 - 907", "T8 - 808", "PHÒNG HỌP T11 - 1", "T10 - 1003", "T4 - 402", "HL - T4", "T9 - 905", "T3 - 304", "T2 - 205", "T9 - 901", "T5 - 504", "T2 - 202", "HL - T10", "T9 - 904", "HL- T8", "T6 - 605", "T3-301", "HL - T11", "T6 - 603", "HL - T7", "T6 - 607", "PHÒNG  HỌP 802", "T7 - 707", "PHÒNG HỌP 706", "T5 - 501-1", "T7 - 705", "PHÒNG HỌP 606", "T6 - 601", "T4 - 401", "PHÒNG HỌP 702", "T3 - 308", "HL - T5", "HL - T9", "T4 - 407", "T8 - 803", "T7 - 704", "AC LR"];
 const g:Topology={nodes:[{id:"g",type:"gateway",name:"Gateway"},...names.map((name,i)=>({...ap(name),id:`ap${i}`}))],links:names.map((_,i)=>({id:`u${i}`,source:"g",target:`ap${i}`,type:"uplink",layer:"physical",evidence:"observed",observedAt:at})),observedAt:at,warnings:[]};
 const options={expanded:new Set<string>(),groupByFloor:true};const a=buildNetworkLayout(g,options),b=buildNetworkLayout({...g,nodes:[...g.nodes].reverse(),links:[...g.links].reverse()},options);
 expect(a.nodes.filter(n=>n.data.floorSection)).toHaveLength(12);expect(a.nodes.filter(n=>n.data.device.type==="ap")).toHaveLength(73);
 expect(Object.fromEntries(a.nodes.map(n=>[n.id,n.position]))).toEqual(Object.fromEntries(b.nodes.map(n=>[n.id,n.position])));
 for(const node of a.nodes.filter(n=>n.data.device.type==="ap"&&n.data.device.name!=="AC LR"))expect(deviceFloor(node.data.device)).not.toBeNull();
});
