import { describe, expect, it } from 'vitest';
import { clone, createDocument, createNode, setNodeMedia } from '../src/lib/template-document';
import { documentToPuck, puckToDocument, requiresLegacyEditor, createPuckNode } from '../src/lib/puck/adapter';
function fixture() {
  const doc=createDocument();
  const section=doc.variants.mobile.sections[0];
  section.mode='flow'; section.nodes=[];
  const container=createNode('container'); const title=createNode('title');
  title.hidden=true; title.locked=true; (title.element as any).extension={keep:1};
  const image=createNode('image'); setNodeMedia(image,'src','/api/media/library/photo.jpg');
  container.children=[title,image]; section.nodes=[container,createNode('image_slider')];
  return doc;
}
describe('lossless Puck adapter',()=>{
 it('preserves all legacy data, nested media and inactive surfaces exactly',()=>{
  const doc=fixture(); const before=clone(doc);
  expect(puckToDocument(documentToPuck(doc,'mobile'),doc,'mobile')).toEqual(doc);
  expect(doc).toEqual(before);
 });
 it('changes one text without changing layout, hidden flags or other devices',()=>{
  const doc=fixture(); const data:any=documentToPuck(doc,'mobile');
  data.content[0].props.items[0].props.items[0].props.content='Updated';
  const next=puckToDocument(data,doc,'mobile'); const expected=clone(doc);
  (expected.variants.mobile.sections[0].nodes[0].children![0].element as any).content='Updated';
  expect(next).toEqual(expected);
 });
 it('honors reordered/duplicated IDs while preserving the base object',()=>{
  const doc=fixture(); const data:any=documentToPuck(doc,'mobile');
  const copy=clone(data.content[0].props.items[1]); copy.props.id='copy';
  data.content[0].props.items.unshift(copy);
  const next=puckToDocument(data,doc,'mobile');
  expect(next.variants.mobile.sections[0].nodes[0].id).toBe('copy');
  expect(next.variants.mobile.sections[0].nodes[0].element.id).toBe('copy');
  expect(doc.variants.mobile.sections[0].nodes).toHaveLength(2);
 });
 it('creates dropped supported components and rejects malformed payloads',()=>{
  const doc=fixture(); const data:any=documentToPuck(doc,'mobile');
  data.content[0].props.items.push({type:'CountdownTimer',props:{id:'new',seconds:8}});
  const node:any=puckToDocument(data,doc,'mobile').variants.mobile.sections[0].nodes.at(-1);
  expect(node.studio).toMatchObject({kind:'CountdownTimer',seconds:8});
  expect(node.element.id).toBe('new');
  expect(()=>puckToDocument({...data,content:[{type:'Unknown',props:{id:'bad'}}]},doc,'mobile')).toThrow();
  data.content[0].props.columns=NaN;
  expect(()=>puckToDocument(data,doc,'mobile')).toThrow();
 });
 it('edits one gate surface without changing portal or flow settings',()=>{
  const doc=fixture(); const data:any=documentToPuck(doc,'mobile','video_gate');
  data.root.props.bgColor='#112233';
  const next=puckToDocument(data,doc,'mobile','video_gate');
  expect(next.variants.mobile.sections).toEqual(doc.variants.mobile.sections);
  expect(next.variants.mobile.flow).toEqual(doc.variants.mobile.flow);
  expect(next.variants.mobile.screens!.video_gate!.background.color).toBe('#112233');
 });
 it('retains media references for unchanged fields and updates changed sources',()=>{
  const doc=fixture(); const data:any=documentToPuck(doc,'mobile');
  data.content[0].props.items[0].props.items[1].props.src='https://example.org/image.png';
  const node=puckToDocument(data,doc,'mobile').variants.mobile.sections[0].nodes[0].children![1];
  expect(node.media.src).toEqual({kind:'external',url:'https://example.org/image.png'});
 });
 it('keeps freeform on legacy editor and covers all requested component kinds',()=>{
  const doc=fixture(); expect(requiresLegacyEditor(doc,'mobile')).toBe(false);
  doc.variants.mobile.sections[0].mode='freeform'; expect(requiresLegacyEditor(doc,'mobile')).toBe(true);
  for(const name of ['Logo','Heading','Text','Image','Video','Container','Grid','Spacer','Button','BackgroundImage','BackgroundVideo','Gradient','AdvertisementVideo','CountdownTimer','ProgressBar','WiFiConnectButton','TermsConditions']) {
   expect(createPuckNode(name,390).id).toBeTruthy();
  }
 });
 it('supports adding typography and background fields absent in legacy elements',()=>{
  const doc=fixture(); const data:any=documentToPuck(doc,'mobile');
  data.content[0].props.items[0].props.items[0].props.fontFamily='Arial';
  const next=puckToDocument(data,doc,'mobile');
  expect((next.variants.mobile.sections[0].nodes[0].children![0].element as any).fontFamily).toBe('Arial');
 });
 it('serializes new studio component styling and media alongside existing media refs',()=>{
  const doc=fixture(); const data:any=documentToPuck(doc,'mobile');
  data.content[0].props.items.push({type:'BackgroundImage',props:{id:'bg',src:'https://example.org/bg.jpg',color:'#112233',animation:'rise'}});
  const node:any=puckToDocument(data,doc,'mobile').variants.mobile.sections[0].nodes.at(-1);
  expect(node.studio).toMatchObject({kind:'BackgroundImage',src:'https://example.org/bg.jpg',color:'#112233',animation:'rise'});
  expect(node.media.src).toEqual({kind:'external',url:'https://example.org/bg.jpg'});
 });
 it('installs AdvertisementVideo in the mandatory flow instead of as decorative content',()=>{
  const doc=fixture(); doc.variants.mobile.flow.videoGate!.element.enabled=false;
  const data:any=documentToPuck(doc,'mobile');
  data.content[0].props.items.push({type:'AdvertisementVideo',props:{id:'ad',videoUrl:'https://example.org/ad.mp4',skipAfter:5}});
  const next=puckToDocument(data,doc,'mobile');
  expect(next.variants.mobile.flow.videoGate?.element).toMatchObject({type:'video_gate',videoUrl:'https://example.org/ad.mp4',skipAfter:5});
  expect(next.variants.mobile.sections[0].nodes.some(n=>n.id==='ad')).toBe(false);
  expect(next.variants.mobile.screens!.video_gate).toBeDefined();
 });
 it('uses canonical surface background media keys and preserves other refs',()=>{
  const doc=fixture(); const surface=doc.variants.mobile;
  surface.backgroundMedia.image={kind:'external',url:'https://example.org/old.jpg'};
  surface.backgroundMedia.custom={kind:'external',url:'https://example.org/custom.jpg'};
  const data:any=documentToPuck(doc,'mobile');
  expect(data.root.props.imageUrl).toBe('https://example.org/old.jpg');
  expect(puckToDocument(data,doc,'mobile')).toEqual(doc);
  data.root.props.imageUrl='https://example.org/new.jpg';
  const next=puckToDocument(data,doc,'mobile');
  expect(next.variants.mobile.backgroundMedia.image).toEqual({kind:'external',url:'https://example.org/new.jpg'});
  expect(next.variants.mobile.backgroundMedia.custom).toEqual(surface.backgroundMedia.custom);
 });
 it('rejects IDs colliding with untouched screens or gates',()=>{
  const doc=fixture(); const gate=createNode('video_gate');doc.variants.mobile.flow.videoGate=gate;
  const data:any=documentToPuck(doc,'mobile');data.content[0].props.items[0].props.id=gate.id;
  expect(()=>puckToDocument(data,doc,'mobile')).toThrow(/id/i);
 });
 it('rejects zero-size layouts before saving and hoists nested new advertisement gates',()=>{
  const doc=fixture(); const bad:any=documentToPuck(doc,'mobile');
  bad.content[0].props.items[0].props.node.layout.width=0; delete bad.content[0].props.items[0].props.layoutWidth;
  expect(()=>puckToDocument(bad,doc,'mobile')).toThrow(/layout/i);
  delete doc.variants.mobile.flow.videoGate;
  const data:any=documentToPuck(doc,'mobile');
  data.content[0].props.items[0].props.items.push({type:'AdvertisementVideo',props:{id:'nested-ad',videoUrl:'https://example.org/ad.mp4'}});
  const next=puckToDocument(data,doc,'mobile');
  expect(next.variants.mobile.flow.videoGate?.id).toBe('nested-ad');
  expect(next.variants.mobile.sections[0].nodes[0].children!.some(n=>n.id==='nested-ad')).toBe(false);
  expect(next.variants.tablet).toEqual(doc.variants.tablet);
 });
 it('gives newly dropped containers responsive studio layout without altering existing containers',()=>{
  const container:any=createPuckNode('Container',390);
  expect(container.studio).toMatchObject({kind:'Container',columns:1,gap:16,padding:16});
  const doc=fixture(); const originalContainer=doc.variants.mobile.sections[0].nodes[0];
  expect((originalContainer as any).studio).toBeUndefined();
  expect(puckToDocument(documentToPuck(doc,'mobile'),doc,'mobile')).toEqual(doc);
 });
 it('wraps loose top-level drops in stable responsive sections and preserves existing sections',()=>{
  const doc=fixture();const data:any=documentToPuck(doc,'mobile');const sectionId=data.content[0].props.id;
  data.content.unshift({type:'Heading',props:{id:'loose-title',content:'Welcome'}});
  data.content.push({type:'Button',props:{id:'loose-button',text:'More'}});
  const next=puckToDocument(data,doc,'mobile');
  expect(next.variants.mobile.sections).toHaveLength(3);
  expect(next.variants.mobile.sections[1]).toEqual(doc.variants.mobile.sections[0]);
  expect(next.variants.mobile.sections[1].id).toBe(sectionId);
  expect(next.variants.mobile.sections[0].nodes[0].id).toBe('loose-title');
  expect(next.variants.mobile.sections[2].nodes[0].id).toBe('loose-button');
  expect(puckToDocument(data,doc,'mobile')).toEqual(next);
 });
 it('preserves background media inputs and gives new basic text readable defaults',()=>{
  expect((createPuckNode('Heading',390).element as any).color).toBe('#0f172a');
  expect((createPuckNode('Text',390).element as any).color).toBe('#475569');
  const background:any=createPuckNode('BackgroundImage',390);expect(background.studio.src).toBe('');
  const doc=fixture();const data:any=documentToPuck(doc,'mobile');
  data.content[0].props.items.push({type:'BackgroundVideo',props:{id:'bgvideo',src:'https://example.org/video.mp4',poster:'https://example.org/poster.jpg'}});
  const node:any=puckToDocument(data,doc,'mobile').variants.mobile.sections[0].nodes.at(-1);
  expect(node.studio).toMatchObject({kind:'BackgroundVideo',src:'https://example.org/video.mp4',poster:'https://example.org/poster.jpg'});
  expect(node.media.poster).toEqual({kind:'external',url:'https://example.org/poster.jpg'});
 });
 it('adds and clears generic animation without moving ordinary typography into studio',()=>{
  const doc=fixture();const data:any=documentToPuck(doc,'mobile');
  const title=data.content[0].props.items[0].props.items[0];
  title.props.animation='rise';title.props.fontSize='32px';
  const next=puckToDocument(data,doc,'mobile');let node:any=next.variants.mobile.sections[0].nodes[0].children![0];
  expect(node.studio).toEqual({kind:'Heading',animation:'rise'});
  expect(node.element.fontSize).toBe('32px');
  const updated:any=documentToPuck(next,'mobile');updated.content[0].props.items[0].props.items[0].props.animation='none';
  node=puckToDocument(updated,next,'mobile').variants.mobile.sections[0].nodes[0].children![0];
  expect(node.studio.animation).toBe('none');
 });
 it('updates a hoisted advertisement on successive Puck changes while rejecting another gate',()=>{
  const doc=fixture();doc.variants.mobile.flow.videoGate!.element.enabled=false;
  const data:any=documentToPuck(doc,'mobile');
  data.content[0].props.items.push({type:'AdvertisementVideo',props:{id:'dropped-ad',videoUrl:'https://example.org/first.mp4',skipAfter:5}});
  const first=puckToDocument(data,doc,'mobile');
  data.content[0].props.items.at(-1).props.videoUrl='https://example.org/second.mp4';
  const second=puckToDocument(data,first,'mobile');
  expect(second.variants.mobile.flow.videoGate!.element).toMatchObject({id:'dropped-ad',videoUrl:'https://example.org/second.mp4'});
  expect(second.variants.mobile.sections[0].nodes.some(n=>n.id==='dropped-ad')).toBe(false);
  data.content[0].props.items.push({type:'AdvertisementVideo',props:{id:'different-ad',videoUrl:'https://example.org/third.mp4'}});
  expect(()=>puckToDocument(data,second,'mobile')).toThrow(/one AdvertisementVideo/);
 });
 it('preserves finite historic transforms accepted by the public validator',()=>{
  const doc=fixture();Object.assign(doc.variants.mobile.sections[0].nodes[0].layout,{x:-20000,rotation:720,width:20000});
  expect(puckToDocument(documentToPuck(doc,'mobile'),doc,'mobile')).toEqual(doc);
 });
 it('rejects duplicate ids, invalid numbers and excessive nesting',()=>{
  const doc=fixture(); const data:any=documentToPuck(doc,'mobile');
  data.content[0].props.items.push(clone(data.content[0].props.items[0]));
  expect(()=>puckToDocument(data,doc,'mobile')).toThrow(/id/i);
  const deep:any=documentToPuck(doc,'mobile'); let items=deep.content[0].props.items;
  for(let i=0;i<12;i++){const item={type:'Container',props:{id:`deep-${i}`,items:[]}};items.push(item);items=item.props.items;}
  expect(()=>puckToDocument(deep,doc,'mobile')).toThrow(/depth/i);
 });
});
