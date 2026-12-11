import {test,expect,type Page} from '@playwright/test';
const names=["PHÒNG HỌP 906", "T3 - 302", "HL - T6", "T5 - 507", "T4 - 403", "HL - T2", "T9 - 903 ", "PHÒNG HỌP 902", "T8 - 804", "T8 - 805 ", "T7 - 701", "T4 - 404", "T3-Bãi Xe", "T8 - 807", "T5 - 503", "T3 - 303", "T1 - Sảnh", "T2 - 203", "T4 - 405(Phòng họp)", "T5 - 506", "T5 - 502", "T2 - 205", "T7 - 703", "T3 - 305", "T8 - 801", "T5-501-2", "HL - T3", "T9 - 908", "Phòng họp 702", "T11-P.TrưngBày ", "PHÒNG HỌP T11 - 2", "T3 - 306", "PHÒNG HỌP 602", "PHÒNG HỌP 806", "T5 - 505", "T1 - Phòng sách", "T9 - 907", "T8 - 808", "PHÒNG HỌP T11 - 1", "T10 - 1003", "T4 - 402", "HL - T4", "T9 - 905", "T3 - 304", "T2 - 205", "T9 - 901", "T5 - 504", "T2 - 202", "HL - T10", "T9 - 904", "HL- T8", "T6 - 605", "T3-301", "HL - T11", "T6 - 603", "HL - T7", "T6 - 607", "PHÒNG  HỌP 802", "T7 - 707", "PHÒNG HỌP 706", "T5 - 501-1", "T7 - 705", "PHÒNG HỌP 606", "T6 - 601", "T4 - 401", "PHÒNG HỌP 702", "T3 - 308", "HL - T5", "HL - T9", "T4 - 407", "T8 - 803", "T7 - 704", "AC LR"];
async function setup(page:Page,provider='unifi'){
 const state={mode:'fresh' as 'fresh'|'zero'|'missing'|'stale'};
 await page.addInitScript(()=>{localStorage.setItem('token',`test.${btoa(JSON.stringify({id:'qa',username:'qa',role:'OPERATOR', permissions: {dashboard:"view",monitor:"view",attendance:"view",templates:"view",campaigns:"view",media:"view",reports:"view",unifi:"view",mikrotik:"view"},exp:4102444800}))}.test`);Object.defineProperty(Element.prototype,'requestFullscreen',{configurable:true,value:()=>Promise.reject(Error('fixture fallback'))});});
 await page.emulateMedia({reducedMotion:'no-preference'});
 const nodes:any[]=provider==='unifi'?[{id:'gateway',type:'gateway',name:'Gateway thực',ip:'192.168.0.1',status:'online'},...Array.from({length:73},(_,i)=>({id:`ap${i}`,type:'ap',name:names[i],status:'online',ip:`192.168.0.${i+10}`})),...Array.from({length:120},(_,i)=>({id:`c${i}`,type:'client',name:`Máy khách ${i}`,status:'observed',ip:`10.0.0.${i+1}`}))]:Array.from({length:5},(_,i)=>({id:`r${i}`,type:i?'switch':'gateway',name:`Thiết bị ${i}`,ip:`192.168.0.${i+1}`,status:'online',meta:{provider:'mikrotik',managed:true,deviceRole:i?'access-switch':'router'}}));
 const links:any[]=provider==='unifi'?[...Array.from({length:73},(_,i)=>({id:`u${i}`,source:'gateway',target:`ap${i}`,type:'uplink'})),...Array.from({length:120},(_,i)=>({id:`w${i}`,source:`ap${i%73}`,target:`c${i}`,type:'wireless'}))]:nodes.flatMap(a=>nodes.filter(b=>b.id!==a.id).map(b=>({id:`${a.id}-${b.id}`,source:a.id,target:b.id,type:'neighbor',sourcePort:'ether2',targetPort:'ether3'})));
 const sample=()=>state.mode==='missing'?undefined:({downloadBps:state.mode==='zero'?0:1200000,uploadBps:state.mode==='zero'?0:340000,downloadBytes:1200000,uploadBytes:340000,sampledAt:new Date(Date.now()-(state.mode==='stale'?60000:0)).toISOString(),source:'observed fixture',perspective:provider==='unifi'?'user':'interface'});
 await page.route('**/api/**',route=>{
  const path=new URL(route.request().url()).pathname;let data:any=[];
  if(path==='/api/auth/me')data={id:'qa',username:'qa',role:'OPERATOR', permissions: {dashboard:"view",monitor:"view",attendance:"view",templates:"view",campaigns:"view",media:"view",reports:"view",unifi:"view",mikrotik:"view"}};
  else if(path==='/api/network/connections')data=[{id:'fixture',name:'Fixture',provider:provider.toUpperCase(),isDefault:true,config:{site:'default'}}];
  else if(path==='/api/unifi/info')data=[{name:'default',desc:'Office'}];
  else if(path.endsWith('/topology/traffic'))data={nodes:Object.fromEntries(nodes.map(n=>[n.id,sample()])),links:Object.fromEntries(links.map(e=>[e.id,sample()])),sampledAt:new Date().toISOString()};
  else if(path.endsWith('/topology'))data={nodes:nodes.map(n=>({...n,traffic:sample()})),links:links.map(e=>({...e,layer:'physical',evidence:'/ip/neighbor',observedAt:new Date().toISOString(),traffic:sample()})),observedAt:new Date().toISOString(),warnings:[]};
  return route.fulfill({json:{success:true,data}});
 });
 return state;
}


for(const width of [1366,1920])test(`floor groups match real AP names, right to left and stable cables at ${width}`,async({page})=>{
 await page.setViewportSize({width,height:width===1366?768:1080});await setup(page);const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/admin/unifi/topology?connectionId=fixture&siteId=default');
 await expect(page.locator('.network-floor-heading')).toHaveCount(12);
 await expect(page.locator('[data-floor-section="Tầng 6"]')).toHaveCount(1);
 const geometry=()=>page.locator('.react-flow__node').evaluateAll(els=>els.map(el=>({name:el.querySelector('h3')?.textContent,id:el.getAttribute('data-id'),x:(el as HTMLElement).offsetLeft,y:el.getBoundingClientRect().y,transform:(el as HTMLElement).style.transform})));
 const by=await geometry();const get=(name:string)=>by.find(n=>n.name===name)!;
 const x=(n:typeof by[number])=>Number(n.transform.match(/translate\((-?[\d.]+)px/)?.[1]);
 expect(x(get('T6 - 601'))).toBeGreaterThan(x(get('PHÒNG HỌP 602')));expect(x(get('PHÒNG HỌP 602'))).toBeGreaterThan(x(get('T6 - 603')));
 expect(get('T6 - 601').y).toBe(get('PHÒNG HỌP 602').y);expect(get('T6 - 601').y).not.toBe(get('T7 - 701').y);
 const cables=async()=>{await expect(page.locator('.react-flow__edge')).toHaveCount(names.length);expect(await page.locator('.react-flow__edge path.network-edge-line').evaluateAll(paths=>paths.every(p=>! /NaN|Infinity/.test(p.getAttribute('d')||'')&&(p as SVGPathElement).getTotalLength()>0))).toBe(true)};
 await cables();for(const c of ['4','8','6']){await page.getByLabel('Số AP mỗi hàng').selectOption(c);await cables();}
 await page.getByLabel('Lọc tầng').selectOption('6');await expect(page.locator('.network-floor-heading')).toHaveCount(1);await expect(page.locator('.network-device-card').filter({hasText:'HL - T6'})).toHaveCount(1);await expect(page.locator('.network-device-card').filter({hasText:'PHÒNG HỌP 606'})).toHaveCount(1);await expect(page.locator('.react-flow__node')).toHaveCount(8);
 await page.getByLabel('Lọc tầng').selectOption('all');await cables();await page.getByRole('button',{name:'Toàn màn hình',exact:true}).click();await expect(page.locator('.network-workspace')).toHaveClass(/is-fullscreen/);await cables();await expect(page.locator('.network-monitor-banner img')).toBeVisible();await page.screenshot({path:`.tmp/floor-topology-20261108/floors-${width}.png`});await page.getByRole('button',{name:'Thoát toàn màn hình',exact:true}).click();await cables();expect(errors).toEqual([]);
});
