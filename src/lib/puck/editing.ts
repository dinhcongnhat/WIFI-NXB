import type {Data} from './adapter';
import {clone,uid,DEVICE_KEYS,screenSurface,flattenNodes,findNode,createSection,type TemplateDocumentV2,type DeviceVariant,type ScreenId,type DesignNode} from '@/lib/template-document';
import {syncDeviceChanges} from '@/lib/cms/device-sync';
import {puckToDocument} from './adapter';
import {linkDocumentContent} from './commands';

/** Content/structure is shared; geometry, grouping and visibility stay device-local. */
export function applyPortalEditorChange(data:Data,previous:TemplateDocumentV2,device:DeviceVariant,screen:ScreenId='portal'):TemplateDocumentV2{
 const next=puckToDocument(data,previous,device,screen);
 syncDeviceChanges(previous,next,device,next.deviceSync??'content');
 const oldSurface=screenSurface(previous.variants[device],screen),surface=screenSurface(next.variants[device],screen);
 const oldNodes=oldSurface.sections.flatMap(s=>flattenNodes(s.nodes));const nodes=surface.sections.flatMap(s=>flattenNodes(s.nodes));
 const removed=new Set(oldNodes.filter(n=>!nodes.some(p=>p.id===n.id)&&!n.locked&&n.element.type!=='flow_content').map(n=>n.contentId).filter(Boolean));
 const added=nodes.filter(n=>!oldNodes.some(p=>p.id===n.id)&&!n.group&&n.element.type!=='flow_content');
 for(const n of added)n.contentId||=uid();
 const oldIds=new Set(oldNodes.map(n=>n.id));
 const roots=added.filter(n=>!nodes.some(parent=>parent.children?.some(c=>c.id===n.id)&&!oldIds.has(parent.id)));
 for(const target of DEVICE_KEYS.filter(d=>d!==device)){
  const targetSurface=screenSurface(next.variants[target],screen);
  const remove=(list:DesignNode[]):DesignNode[]=>list.filter(n=>n.locked||n.element.type==='flow_content'||!removed.has(n.contentId)).map(n=>n.children?{...n,children:remove(n.children)}:n);
  for(const section of targetSurface.sections)section.nodes=remove(section.nodes);
  const existing=()=>targetSurface.sections.flatMap(s=>flattenNodes(s.nodes));
  for(const n of roots){if(n.contentId&&existing().some(p=>p.contentId===n.contentId))continue;
   const copy=clone(n);const regenerate=(node:DesignNode)=>{node.id=uid();node.element.id=node.id;node.children?.forEach(regenerate);};regenerate(copy);
   const parent=nodes.find(p=>p.children?.some(c=>c.id===n.id));const peerParent=parent?.contentId?existing().find(p=>p.contentId===parent.contentId):undefined;
   let section=targetSurface.sections[0];if(!section){section=createSection(next.variants[target].viewport,'freeform');section.heightMode='fixed';targetSurface.sections.push(section);}
   const limit=peerParent?.group||peerParent?.layout||{width:section.width,height:Math.min(section.height,next.variants[target].viewport.height)};
   const factor=Math.min(1,(limit.width-32)/copy.layout.width,(limit.height-32)/copy.layout.height);copy.layout.width=Math.max(16,copy.layout.width*factor);copy.layout.height=Math.max(8,copy.layout.height*factor);copy.layout.x=Math.max(0,(limit.width-copy.layout.width)/2);copy.layout.y=Math.max(0,(limit.height-copy.layout.height)/2);delete copy.grid;
   if(peerParent)(peerParent.children||=[]).push(copy);else section.nodes.push(copy);
  }
 }
 return next;
}
