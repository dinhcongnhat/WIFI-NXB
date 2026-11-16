import {describe,it,expect} from 'vitest';
import {createDocument,createNode,clone,screenSurface} from '../src/lib/template-document';
import {documentToPuck,puckToDocument} from '../src/lib/puck/adapter';
import {applyPortalEditorChange} from '../src/lib/puck/editing';
import {layoutMatrix,multiply,invert,point,transformLayout} from '../src/lib/puck/geometry';
import {groupNodes,ungroupNode,alignNodes,orderNodes,deleteLinkedNodes,linkDocumentContent} from '../src/lib/puck/commands';
import {portalSectionHeight} from '../src/lib/portal-layout';

describe('professional canvas geometry',()=>{
 it('inverts nested rotated and scaled transforms without bounding-box scale errors',()=>{
  const parent=layoutMatrix({x:80,y:45,width:300,height:200,rotation:32});
  const child=layoutMatrix({x:20,y:50,width:80,height:40,rotation:-15});
  const matrix=multiply([.55,0,0,.55,100,200],multiply(parent,child));
  const p={x:14.25,y:22.5};const back=point(invert(matrix),point(matrix,p));
  expect(back.x).toBeCloseTo(p.x,8);expect(back.y).toBeCloseTo(p.y,8);
 });
 it('transforms a rotated node through a rotated parent without losing its angle',()=>{
  const l={x:20,y:40,width:100,height:50,rotation:25};
  const p=layoutMatrix({x:80,y:100,width:400,height:200,rotation:30});
  expect(transformLayout(l,p).rotation).toBeCloseTo(55);
 });
});
describe('freeform persistence',()=>{
 it('roundtrips X/Y, section mode and fixed height on all screens',()=>{
  const doc=createDocument();const surface=screenSurface(doc.variants.mobile,'portal');
  surface.sections[0].nodes=[createNode('image')];
  const data:any=documentToPuck(doc,'mobile');data.content[0].props.mode='freeform';data.content[0].props.sectionHeight=1100;data.content[0].props.heightMode='fixed';
  Object.assign(data.content[0].props.items[0].props,{layoutX:47,layoutY:133});
  const next=puckToDocument(data,doc,'mobile');
  expect(next.variants.mobile.sections[0]).toMatchObject({mode:'freeform',height:1100,heightMode:'fixed'});
  expect(next.variants.mobile.sections[0].nodes[0].layout).toMatchObject({x:47,y:133});
  expect(puckToDocument(documentToPuck(next,'mobile'),next,'mobile')).toEqual(next);
  expect(portalSectionHeight(next.variants.mobile.sections[0],false)).toBe(1100);
 });
 it('edits a gate screen without changing portal nodes',()=>{
  const doc=createDocument();const before=clone(doc.variants.mobile.sections);
  const data:any=documentToPuck(doc,'mobile','announcement');data.content[0].props.name='Màn hình mới';
  const next=applyPortalEditorChange(data,doc,'mobile','announcement');
  expect(next.variants.mobile.screens?.announcement?.sections[0].name).toBe('Màn hình mới');
  expect(next.variants.mobile.sections).toEqual(before);
 });
});
describe('canvas commands',()=>{
 it('groups and ungroups rotated nodes preserving their world positions',()=>{
  const nodes=[createNode('image'),createNode('title')];nodes[0].layout={x:20,y:45,width:120,height:80,rotation:12};nodes[1].layout={x:200,y:100,width:130,height:40,rotation:-8};
  const grouped=groupNodes(nodes,nodes.map(n=>n.id));expect(grouped).toHaveLength(1);
  grouped[0].layout.rotation=25;
  const expected=nodes.map(n=>transformLayout(n.layout,layoutMatrix({...grouped[0].layout,x:0,y:0,rotation:25})));
  const ungrouped=ungroupNode(grouped,grouped[0].id);
  expect(ungrouped).toHaveLength(2);expect(ungrouped[0].layout.rotation).toBeCloseTo(37);
  const restored=ungroupNode(groupNodes(nodes,nodes.map(n=>n.id)),groupNodes(nodes,nodes.map(n=>n.id))[0]?.id||'');
  // A single grouping operation must preserve every corner when undone.
  const g=groupNodes(nodes,nodes.map(n=>n.id));const back=ungroupNode(g,g[0].id);
  back.forEach((n,i)=>{expect(n.layout.x).toBeCloseTo(nodes[i].layout.x);expect(n.layout.y).toBeCloseTo(nodes[i].layout.y);expect(n.layout.rotation).toBeCloseTo(nodes[i].layout.rotation);});
 });
 it('aligns selected siblings and keeps unselected/locked nodes unchanged',()=>{
  const nodes=[createNode('image'),createNode('title'),createNode('description')];nodes.forEach((n,i)=>n.layout.x=20+i*100);nodes[2].locked=true;
  const next=alignNodes(nodes,nodes.map(n=>n.id),'left');expect(next[1].layout.x).toBe(20);expect(next[2].layout.x).toBe(220);expect(nodes[1].layout.x).toBe(120);
  expect(orderNodes(nodes,[nodes[0].id],'front').at(-1)?.id).toBe(nodes[0].id);
 });
 it('links unique existing content and removes corresponding content on every device',()=>{
  const doc=createDocument();for(const v of Object.values(doc.variants)){const n=createNode('title');n.name='Linked title';v.sections[0].nodes=[n];}
  const linked=linkDocumentContent(doc);const node=linked.variants.mobile.sections[0].nodes[0];expect(node.contentId).toBeTruthy();
  expect(linked.variants.desktop.sections[0].nodes[0].contentId).toBe(node.contentId);
  const next=deleteLinkedNodes(linked,'mobile','portal',[node.id]);
  for(const v of Object.values(next.variants))expect(v.sections[0].nodes).toHaveLength(0);
 });
 it('propagates insertions and deletions while preserving unrelated device layouts',()=>{
  const doc=linkDocumentContent(createDocument());const data:any=documentToPuck(doc,'mobile');
  const node=createNode('image');node.id='new-image';node.element.id=node.id;
  data.content[0].props.items.push({type:'Image',props:{id:node.id,node,layoutWidth:180,layoutHeight:90}});
  const next=applyPortalEditorChange(data,doc,'mobile');
  expect(next.variants.desktop.sections.flatMap(s=>s.nodes).some(n=>n.contentId===next.variants.mobile.sections[0].nodes.at(-1)!.contentId)).toBe(true);
 });
});

describe('document invariants',()=>{
 it('rejects invalid group dimensions and content links',async()=>{
  const {validateDocument}=await import('../src/lib/template-document');const doc=createDocument();const n=createNode('container');n.group={width:0,height:80};n.contentId=12 as never;doc.variants.mobile.sections[0].nodes.push(n);
  const errors=validateDocument(doc).map(i=>i.message);expect(errors).toContain('Nhóm không hợp lệ.');expect(errors).toContain('Liên kết nội dung không hợp lệ.');
 });
});
