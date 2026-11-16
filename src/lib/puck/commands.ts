import {clone,uid,DEVICE_KEYS,GATE_SCREENS,screenSurface,flattenNodes,createNode,type DesignNode,type TemplateDocumentV2,type DeviceVariant,type ScreenId} from '@/lib/template-document';
import {bounds,layoutMatrix,multiply,transformLayout,type Matrix} from './geometry';
export type Alignment='left'|'right'|'top'|'bottom'|'centerX'|'centerY'|'distributeX'|'distributeY';
export function mapNodes(nodes:DesignNode[],change:(n:DesignNode)=>DesignNode):DesignNode[]{return nodes.map(n=>change({...n,children:n.children?mapNodes(n.children,change):undefined}));}
export function updateLayouts(nodes:DesignNode[],layouts:Record<string,DesignNode['layout']>):DesignNode[]{return mapNodes(nodes,n=>layouts[n.id]&&!n.locked?{...n,layout:layouts[n.id]}:n);}
export function groupNodes(nodes:DesignNode[],ids:string[]):DesignNode[]{
 const selected=nodes.filter(n=>ids.includes(n.id)&&!n.locked&&n.element.type!=='flow_content');if(selected.length<2)return nodes;
 const b=bounds(selected.map(n=>n.layout));const g=createNode('container');g.name='Nhóm';g.layout={...b,rotation:0};g.group={width:b.width,height:b.height};
 g.children=selected.map(n=>({...clone(n),layout:{...n.layout,x:n.layout.x-b.x,y:n.layout.y-b.y}}));
 const start=nodes.findIndex(n=>n.id===selected[0].id);return nodes.flatMap((n,i)=>i===start?[g]:selected.some(s=>s.id===n.id)?[]:[n]);
}
export function ungroupNode(nodes:DesignNode[],id:string):DesignNode[]{return nodes.flatMap(n=>{if(n.id!==id||!n.group||n.locked)return[n];const m=multiply(layoutMatrix(n.layout),[n.layout.width/n.group.width,0,0,n.layout.height/n.group.height,0,0]);return(n.children||[]).map(c=>({...clone(c),layout:transformLayout(c.layout,m)}));});}
export function alignNodes(nodes:DesignNode[],ids:string[],mode:Alignment):DesignNode[]{
 const selected=nodes.filter(n=>ids.includes(n.id)&&!n.locked);if(selected.length<2)return nodes;const box=bounds(selected.map(n=>n.layout));const changes=new Map<string,DesignNode['layout']>();
 if(mode==='distributeX'||mode==='distributeY'){
  if(selected.length<3)return nodes;const axis=mode==='distributeX'?'x':'y',length=axis==='x'?'width':'height';const sorted=[...selected].sort((a,b)=>a.layout[axis]-b.layout[axis]);const first=sorted[0].layout[axis],last=sorted.at(-1)!.layout;const gap=(last[axis]+last[length]-first-sorted.reduce((s,n)=>s+n.layout[length],0))/(sorted.length-1);let at=first;for(const n of sorted){changes.set(n.id,{...n.layout,[axis]:at});at+=n.layout[length]+gap;}
 }else for(const n of selected){const l={...n.layout},b=bounds([l]);if(mode==='left')l.x+=box.x-b.x;if(mode==='right')l.x+=box.x+box.width-b.x-b.width;if(mode==='top')l.y+=box.y-b.y;if(mode==='bottom')l.y+=box.y+box.height-b.y-b.height;if(mode==='centerX')l.x+=box.x+box.width/2-b.x-b.width/2;if(mode==='centerY')l.y+=box.y+box.height/2-b.y-b.height/2;changes.set(n.id,l);}
 return nodes.map(n=>changes.has(n.id)?{...n,layout:changes.get(n.id)!}:n);
}
export function orderNodes(nodes:DesignNode[],ids:string[],direction:'front'|'back'|'up'|'down'):DesignNode[]{const result=[...nodes];const movable=(n:DesignNode)=>ids.includes(n.id)&&!n.locked;if(direction==='front')return[...result.filter(n=>!movable(n)),...result.filter(movable)];if(direction==='back')return[...result.filter(movable),...result.filter(n=>!movable(n))];if(direction==='up'){for(let i=result.length-2;i>=0;i--)if(movable(result[i])&&!movable(result[i+1]))[result[i],result[i+1]]=[result[i+1],result[i]];}else for(let i=1;i<result.length;i++)if(movable(result[i])&&!movable(result[i-1]))[result[i],result[i-1]]=[result[i-1],result[i]];return result;}
function signature(n:DesignNode){const e=n.element as unknown as Record<string,unknown>;return JSON.stringify([n.element.type,n.name,e.content,e.text,e.src,e.videoUrl]);}
/** Link only unambiguous peers within the same screen; names alone are never enough. */
export function linkDocumentContent(source:TemplateDocumentV2):TemplateDocumentV2{
 const doc=clone(source);for(const screen of ['portal',...GATE_SCREENS] as ScreenId[]){const lists=DEVICE_KEYS.map(d=>screenSurface(doc.variants[d],screen).sections.flatMap(s=>flattenNodes(s.nodes)).filter(n=>!n.group));const sigs=new Set(lists.flatMap(list=>list.map(signature)));for(const sig of sigs){const peers=lists.map(list=>list.filter(n=>signature(n)===sig));if(peers.some(p=>p.length>1))continue;const linked=peers.flat();const existing=new Set(linked.map(n=>n.contentId).filter(Boolean));if(existing.size>1)continue;const id=existing.values().next().value||uid();linked.forEach(n=>n.contentId=id);}}
 return doc;
}
export function deleteLinkedNodes(source:TemplateDocumentV2,device:DeviceVariant,screen:ScreenId,ids:string[]):TemplateDocumentV2{
 const doc=clone(source),active=screenSurface(doc.variants[device],screen);const picked=active.sections.flatMap(s=>flattenNodes(s.nodes)).filter(n=>ids.includes(n.id)&&!n.locked&&n.element.type!=='flow_content');const all=picked.flatMap(n=>flattenNodes([n]));const links=new Set(all.map(n=>n.contentId).filter(Boolean));const remove=(nodes:DesignNode[]):DesignNode[]=>nodes.filter(n=>n.element.type==='flow_content'||n.locked||(!all.some(p=>p.id===n.id)&&!links.has(n.contentId))).map(n=>n.children?{...n,children:remove(n.children)}:n);
 for(const d of DEVICE_KEYS)for(const s of screenSurface(doc.variants[d],screen).sections)s.nodes=remove(s.nodes);return doc;
}
export function duplicateLinkedNodes(source:TemplateDocumentV2,device:DeviceVariant,screen:ScreenId,ids:string[]):TemplateDocumentV2{
 const doc=clone(source);const active=screenSurface(doc.variants[device],screen).sections.flatMap(s=>flattenNodes(s.nodes));const picked=active.filter(n=>ids.includes(n.id)&&!n.locked&&n.element.type!=='flow_content');const oldLinks=new Set(picked.flatMap(n=>flattenNodes([n])).map(n=>n.contentId).filter(Boolean));const newLinks=new Map([...oldLinks].map(id=>[id,uid()]));
 const copy=(n:DesignNode):DesignNode=>{const c=clone(n);c.id=uid();c.element.id=c.id;if(c.contentId)c.contentId=newLinks.get(c.contentId)||uid();c.layout.x+=16;c.layout.y+=16;if(c.children)c.children=c.children.map(child=>{const result=copy(child);result.layout.x-=16;result.layout.y-=16;return result;});return c;};
 const run=(nodes:DesignNode[],d:DeviceVariant):DesignNode[]=>nodes.flatMap(n=>{if((d===device&&picked.some(p=>p.id===n.id))||(!n.group&&n.contentId&&oldLinks.has(n.contentId)))return[n,copy(n)];return[n.children?{...n,children:run(n.children,d)}:n];});for(const d of DEVICE_KEYS)for(const s of screenSurface(doc.variants[d],screen).sections)s.nodes=run(s.nodes,d);return doc;
}
