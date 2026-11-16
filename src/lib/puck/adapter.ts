export type Data = {content: Array<{type:string;props:Record<string,any>}>;root: {props?:Record<string,any>};zones?:Record<string,Array<{type:string;props:Record<string,any>}>>};
import { clone, createNode, createSection, createScreenSurface, materializeElement, mediaRef, mediaUrl, screenSurface, setNodeMedia, type DesignNode, type DesignSection, type DesignSurface, type DeviceVariant, type NodeElement, type ScreenId, type TemplateDocumentV2 } from '../template-document';

type Props = Record<string, any>;
type Item = { type: string; props: Props };
type StudioNode = DesignNode & { studio?: Props };
const TYPES: Record<string, NodeElement['type']> = {
  Logo:'logo', Heading:'title', Text:'description', Image:'image', Video:'video',
  Container:'container', Grid:'container', Spacer:'spacer', Button:'description',
  BackgroundImage:'shape', BackgroundVideo:'video', Gradient:'shape', AdvertisementVideo:'video_gate',
  CountdownTimer:'description', ProgressBar:'description', WiFiConnectButton:'connect_button', TermsConditions:'description',
};
const SPECIAL = new Set(['Grid','Button','BackgroundImage','BackgroundVideo','Gradient','CountdownTimer','ProgressBar','TermsConditions']);
const STUDIO_FIELDS = ['text','href','seconds','value','max','background','columns','gap','padding','animation','src','poster'];
const STYLE_FIELDS = ['color','bgColor','fontFamily','fontSize','fontWeight','align','lineHeight','letterSpacing','borderRadius','radius','shadow','paddingX','paddingY','objectFit','animation','opacity','borderStyle','borderColor','borderWidth'];
const NODE_FIELDS = ['name','hidden','locked','layoutX','layoutY','layoutWidth','layoutHeight','layoutRotation','gridColumn','gridRow','gridColumnSpan','gridRowSpan'];
const MAX_DEPTH=10;
const MAX_ITEMS=2000;

export function componentNameForNode(node: DesignNode): string {
  const studio=(node as StudioNode).studio;
  if(studio?.kind && Object.hasOwn(TYPES,studio.kind)) return studio.kind;
  return Object.entries(TYPES).find(([name,type])=>!SPECIAL.has(name)&&type===node.element.type)?.[0] || 'LegacyElement';
}
export function createPuckNode(componentName:string,width:number):DesignNode {
  const type=TYPES[componentName];
  if(!type || !Number.isFinite(width) || width<1 || width>10000) throw new Error('Invalid Puck component or width');
  const node=createNode(type,width) as StudioNode;
  if(componentName==='Heading') (node.element as unknown as Props).color='#0f172a';
  if(componentName==='Text') (node.element as unknown as Props).color='#475569';
  if(SPECIAL.has(componentName)||componentName==='Container') {
    node.studio={kind:componentName};
    if(componentName==='Container') Object.assign(node.studio,{columns:1,gap:16,padding:16});
    if(componentName==='BackgroundImage'||componentName==='BackgroundVideo') Object.assign(node.studio,{src:''});
    if(componentName==='Grid') Object.assign(node.studio,{columns:2,gap:16,padding:16});
    if(componentName==='Button') Object.assign(node.studio,{text:'Tìm hiểu thêm',href:'',background:'#2563eb',color:'#ffffff'});
    if(componentName==='CountdownTimer') Object.assign(node.studio,{text:'Bỏ qua sau',seconds:5});
    if(componentName==='ProgressBar') Object.assign(node.studio,{value:50,max:100,color:'#2563eb'});
    if(componentName==='TermsConditions') Object.assign(node.studio,{text:'Bằng việc kết nối, bạn đồng ý với Điều khoản sử dụng.'});
    if(componentName==='Gradient') Object.assign(node.studio,{background:'linear-gradient(135deg,#2563eb,#7c3aed)'});
  }
  return node;
}
function nodeProps(node:DesignNode):Props {
  const props:Props={id:node.id,node:clone(node),name:node.name,hidden:node.hidden,locked:node.locked,layoutX:node.layout.x,layoutY:node.layout.y,layoutWidth:node.layout.width,layoutHeight:node.layout.height};
  for(const [key,value] of Object.entries(materializeElement(node))) if(key!=='id'&&key!=='type') props[key]=clone(value);
  if((node as StudioNode).studio) Object.assign(props,clone((node as StudioNode).studio));
  props.layoutRotation=node.layout.rotation;
  props.gridColumn=node.grid?.column||0; props.gridRow=node.grid?.row||0;
  props.gridColumnSpan=node.grid?.columnSpan||1; props.gridRowSpan=node.grid?.rowSpan||1;
  if(['image','video'].includes(node.element.type)) {
    const el=node.element as unknown as Props;
    props.mediaCrop={zoom:el.zoom??1,posX:el.posX??0,posY:el.posY??0,objectFit:el.objectFit||(node.element.type==='video'?'contain':'cover')};
  }
  if(node.children) props.items=node.children.map(child=>nodeItem(child));
  return props;
}
function nodeItem(node:DesignNode,freeform=false):Item {return {type:componentNameForNode(node),props:{...nodeProps(node),freeform,...(node.children?{items:node.children.map(child=>nodeItem(child,freeform||!!node.group))}:{})}};}
function sectionProps(section:DesignSection):Props {
  return {id:section.id,section:clone(section),items:section.nodes.map(node=>nodeItem(node,section.mode==='freeform')),name:section.name,mode:section.mode,sectionWidth:section.width,sectionHeight:section.height,heightMode:section.heightMode,columns:section.columns,gap:section.gap,padding:section.padding,paddingX:section.paddingX,paddingY:section.paddingY,align:section.align,background:section.background,gradient:section.gradient,backgroundImage:section.backgroundImage,backgroundSize:section.backgroundSize,backgroundPosition:section.backgroundPosition,borderRadius:section.borderRadius,borderWidth:section.borderWidth,borderStyle:section.borderStyle,borderColor:section.borderColor,shadow:section.shadow,maxWidth:section.maxWidth};
}
function rootProps(surface:DesignSurface,device:DeviceVariant):Props {
  const b=surface.background as unknown as Props;
  const suffix=device==='mobile'?'Mobile':'Desktop';
  return {surface:clone(surface),bgColor:b.color,bgMode:b.bgMode,gradient:b.gradient,imageUrl:surface.backgroundMedia.image?mediaUrl(surface.backgroundMedia.image):b[`image${suffix}`]||'',videoUrl:surface.backgroundMedia.video?mediaUrl(surface.backgroundMedia.video):b[`video${suffix}`]||'',pagePadding:b.pagePadding,fontFamily:b.fontFamily,focalX:b.focalX,focalY:b.focalY,overlayColor:b.overlayColor,overlayOpacity:b.overlayOpacity};
}
export function requiresLegacyEditor(document:TemplateDocumentV2,device:DeviceVariant,screen:ScreenId='portal'):boolean {
  return screenSurface(document.variants[device],screen).sections.some(section=>section.mode==='freeform');
}
export function documentToPuck(document:TemplateDocumentV2,device:DeviceVariant,screen:ScreenId='portal'):Data {
  const surface=screenSurface(document.variants[device],screen);
  return {root:{props:rootProps(surface,device)},content:surface.sections.map(section=>({type:'Section',props:sectionProps(section)}))} as Data;
}
function record(value:unknown,label:string):asserts value is Props {
  if(!value||typeof value!=='object'||Array.isArray(value)) throw new Error(`Invalid ${label}`);
}
function id(value:unknown,seen:Set<string>):string {
  if(typeof value!=='string'||!value.trim()||value.length>200||seen.has(value)) throw new Error('Invalid or duplicate Puck id');
  seen.add(value); return value;
}
function finite(value:unknown,label:string,min=0,max=10000):void {
  if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max) throw new Error(`Invalid ${label}`);
}
function same(a:unknown,b:unknown):boolean {return JSON.stringify(a)===JSON.stringify(b);}
function applyNode(item:Item,width:number,seen:Set<string>,depth:number,counter:{n:number;gateId?:string;gateClaimed?:boolean}):DesignNode {
  if(depth>MAX_DEPTH) throw new Error('Puck nesting depth exceeded');
  if(++counter.n>MAX_ITEMS) throw new Error('Too many Puck components');
  record(item,'component'); record(item.props,'component props');
  const p=item.props;
  if(!Object.hasOwn(TYPES,item.type)&&item.type!=='LegacyElement') throw new Error('Unknown Puck component');
  if(item.type==='LegacyElement'&&!p.node) throw new Error('Legacy component requires original node');
  const node:StudioNode=p.node?clone(p.node):createPuckNode(item.type,width);
  record(node.element,'node element'); record(node.layout,'node layout'); record(node.media,'node media');
  if(p.node && componentNameForNode(node)!==item.type) throw new Error('Puck component does not match original node');
  const baseline=nodeProps(node);
  // An editor can still contain the node just hoisted into canonical flow on
  // its previous onChange. Reclaim only that exact video ID, once per pass.
  if(item.type==='AdvertisementVideo'&&p.id===counter.gateId&&!counter.gateClaimed) {seen.delete(p.id);counter.gateClaimed=true;}
  node.id=id(p.id,seen); node.element.id=node.id;
  for(const key of NODE_FIELDS) if(Object.hasOwn(p,key)&&!same(p[key],baseline[key])) {
    if(key==='layoutX'||key==='layoutY') {finite(p[key],key,-100000,100000);node.layout[key==='layoutX'?'x':'y']=p[key];}
    else if(key==='layoutWidth'||key==='layoutHeight') {finite(p[key],key,1);node.layout[key==='layoutWidth'?'width':'height']=p[key];}
    else if(key==='layoutRotation') {finite(p[key],key,-360,360);node.layout.rotation=p[key];}
    else if(key.startsWith('grid')) {
      finite(p[key],key,key==='gridColumn'||key==='gridRow'?0:1,1000);
      if(!Number.isInteger(p[key]))throw new Error('Invalid grid placement');
      const prop=key==='gridColumn'?'column':key==='gridRow'?'row':key==='gridColumnSpan'?'columnSpan':'rowSpan';
      if((prop==='column'||prop==='row')&&p[key]===0) delete node.grid;
      else node.grid={column:node.grid?.column||1,row:node.grid?.row||1,...node.grid,[prop]:p[key]};
    }
    else if(key==='hidden'||key==='locked') {if(typeof p[key]!=='boolean') throw new Error(`Invalid ${key}`);node[key]=p[key];}
    else {if(typeof p[key]!=='string'||p[key].length>500) throw new Error('Invalid node name');node.name=p[key];}
  }
  if(Object.hasOwn(p,'layoutHeight')&&p.layoutHeight!==baseline.layoutHeight) {
    if(node.element.type==='image')Object.assign(node.element,{height:`${node.layout.height}px`,aspectRatio:'auto'});
    if(node.element.type==='video')Object.assign(node.element,{frameHeight:`${node.layout.height}px`,aspectRatio:'auto',frameWidth:'100%'});
  }
  if(p.mediaCrop!==undefined&&!same(p.mediaCrop,baseline.mediaCrop)) {
    record(p.mediaCrop,'media crop');
    if(!['image','video'].includes(node.element.type))throw new Error('Invalid crop target');
    const crop=p.mediaCrop;
    finite(crop.zoom,'crop zoom',1,4);finite(crop.posX,'crop horizontal',-1000,1000);finite(crop.posY,'crop vertical',-1000,1000);
    if(!['cover','contain','fill'].includes(crop.objectFit))throw new Error('Invalid crop fit');
    Object.assign(node.element,{zoom:crop.zoom,posX:crop.posX,posY:crop.posY,objectFit:crop.objectFit});
  }
  if(Object.hasOwn(p,'animation')&&!same(p.animation,baseline.animation)) {
    if(!['none','fade','rise'].includes(p.animation))throw new Error('Invalid animation');
    if(!node.studio&&p.animation!=='none'&&item.type!=='LegacyElement')node.studio={kind:item.type};
  }
  const studio=node.studio;
  const element=node.element as unknown as Props;
  const editable=new Set([...Object.keys(element),...STUDIO_FIELDS,...STYLE_FIELDS,...Object.keys(studio||{})]);
  for(const key of editable) {
    if(['id','type','kind','items','node','__proto__','constructor','prototype'].includes(key)||!Object.hasOwn(p,key)||same(p[key],baseline[key])) continue;
    const value=p[key];
    if(typeof value==='number'&&!Number.isFinite(value)) throw new Error(`Invalid ${key}`);
    if(typeof value==='string'&&value.length>100000) throw new Error(`Invalid ${key}`);
    if(key==='src'||key==='poster'||key==='videoUrl'||key==='imageUrl') setNodeMedia(node,key,value);
    if(studio&&(SPECIAL.has(studio.kind)||studio.kind==='Container'||key==='animation')) studio[key]=clone(value);
    else element[key]=clone(value);
  }
  if(p.items!==undefined) {
    if(!Array.isArray(p.items)||p.items.length>500) throw new Error('Invalid nested slot');
    node.children=p.items.map((child:Item)=>applyNode(child,width,seen,depth+1,counter));
  }
  for(const [key,value] of Object.entries(node.layout)) finite(value,`layout ${key}`,key==='width'||key==='height'?Number.MIN_VALUE:-Number.MAX_VALUE,Number.MAX_VALUE);
  return node;
}
export function puckToDocument(data:Data,original:TemplateDocumentV2,device:DeviceVariant,screen:ScreenId='portal'):TemplateDocumentV2 {
  record(data,'Puck data');
  if(!Array.isArray(data.content)) throw new Error('Invalid Puck content');
  const next=clone(original); const variant=next.variants[device];
  if(!variant) throw new Error('Invalid device');
  const surface=clone(screenSurface(variant,screen));
  const root=(data.root?.props||{}) as Props; const before=rootProps(surface,device);
  const background=surface.background as unknown as Props;
  const suffix=device==='mobile'?'Mobile':'Desktop';
  const rootFields:Record<string,string>={bgColor:'color',bgMode:'bgMode',gradient:'gradient',imageUrl:`image${suffix}`,videoUrl:`video${suffix}`,pagePadding:'pagePadding',fontFamily:'fontFamily',focalX:'focalX',focalY:'focalY',overlayColor:'overlayColor',overlayOpacity:'overlayOpacity'};
  for(const [key,target] of Object.entries(rootFields)) if(Object.hasOwn(root,key)&&!same(root[key],before[key])) {
    if(['focalX','focalY','overlayOpacity'].includes(key))finite(root[key],key,0,key==='overlayOpacity'?1:100);
    else if(typeof root[key]!=='string'||root[key].length>5000) throw new Error(`Invalid ${key}`);
    background[target]=root[key];
    if(key==='imageUrl'||key==='videoUrl') {const mediaKey=key==='imageUrl'?'image':'video';const ref=mediaRef(root[key]);if(ref)surface.backgroundMedia[mediaKey]=ref;else delete surface.backgroundMedia[mediaKey];}
  }
  if(data.content.length>500) throw new Error('Too many Puck sections');
  const seen=new Set<string>(); const activeIds=new Set<string>();
  const collect=(nodes:DesignNode[],ids:Set<string>)=>nodes.forEach(node=>{ids.add(node.id);if(node.children)collect(node.children,ids);});
  surface.sections.forEach(section=>{activeIds.add(section.id);collect(section.nodes,activeIds);});
  if(screen!=='portal') variant.sections.forEach(section=>{seen.add(section.id);collect(section.nodes,seen);});
  for(const [key,other] of Object.entries(variant.screens||{})) if(key!==screen&&other) other.sections.forEach(section=>{seen.add(section.id);collect(section.nodes,seen);});
  Object.values(variant.flow).forEach(node=>{if(node)collect([node],seen);});
  // Preserve historic ID reuse, but prevent newly introduced collisions.
  activeIds.forEach(value=>seen.delete(value));
  const counter={n:0,gateId:screen==='portal'?variant.flow.videoGate?.id:undefined}; let addedGate:DesignNode|undefined;
  // Puck permits root drops; represent each contiguous loose run as a flow section.
  // Derive its ID from the first node so repeated onChange calls stay stable.
  const grouped:Item[]=[];let loose:Item[]=[];
  const flushLoose=()=>{
    if(!loose.length)return;
    const first=loose[0];record(first.props,'component props');
    const section=createSection(variant.viewport);
    section.id=`puck-section-${String(first.props.id).slice(0,175)}`;
    grouped.push({type:'Section',props:{...sectionProps(section),items:loose}});
    loose=[];
  };
  for(const raw of data.content as Item[]) {
    record(raw,'component');
    if(raw.type==='Section'){flushLoose();grouped.push(raw);}else loose.push(raw);
  }
  flushLoose();
  surface.sections=grouped.map((item:any)=>{
    record(item,'section'); record(item.props,'section props');
    if(item.type!=='Section') throw new Error('Top-level component must be Section');
    const p=item.props; const section:DesignSection=p.section?clone(p.section):createSection(variant.viewport);
    const baseline=sectionProps(section); section.id=id(p.id,seen);
    if(section.mode!=='flow'&&section.mode!=='freeform') throw new Error('Invalid section mode');
    if(p.mode!==undefined){if(!['flow','freeform'].includes(p.mode))throw new Error('Invalid section mode');section.mode=p.mode;}
    if(p.heightMode!==undefined){if(!['content','fixed'].includes(p.heightMode))throw new Error('Invalid section height mode');section.heightMode=p.heightMode;}
    for(const [prop,target] of [['sectionWidth','width'],['sectionHeight','height']] as const)if(p[prop]!==undefined){finite(p[prop],prop,1,100000);section[target]=p[prop];}
    for(const key of ['name', 'columns', 'gap', 'padding', 'paddingX', 'paddingY', 'align', 'background', 'gradient', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'borderRadius', 'borderWidth', 'borderStyle', 'borderColor', 'shadow', 'maxWidth'] as const) if(Object.hasOwn(p,key)&&!same(p[key],baseline[key])) {
      if(['columns','gap','padding','paddingX','paddingY','borderWidth','maxWidth'].includes(key)) {finite(p[key],key,key==='columns'||key==='maxWidth'?1:0);if(key==='columns'&&(!Number.isInteger(p[key])||p[key]>24)) throw new Error('Invalid columns');}
      else if(typeof p[key]!=='string') throw new Error(`Invalid ${key}`);
      (section as unknown as Props)[key]=p[key];
    }
    if(!Array.isArray(p.items)||p.items.length>500) throw new Error('Invalid section slot');
    const oldOrder=section.nodes.map(node=>node.id).join('|');
    section.nodes=p.items.map((child:Item)=>applyNode(child,variant.viewport.width,seen,0,counter));
    if(oldOrder!==section.nodes.map(node=>node.id).join('|')&&section.mode==='flow')section.nodes.forEach(node=>{delete node.grid;});
    if(screen==='portal') {
      const extract=(nodes:DesignNode[]):DesignNode[]=>nodes.filter(node=>{
        if(node.element.type==='video_gate'&&!activeIds.has(node.id)) {
          if(addedGate||(variant.flow.videoGate&&!variant.flow.videoGate.hidden&&variant.flow.videoGate.element.enabled&&variant.flow.videoGate.id!==node.id))throw new Error('Only one AdvertisementVideo is allowed');
          addedGate=node;return false;
        }
        if(node.children)node.children=extract(node.children);
        return true;
      });
      section.nodes=extract(section.nodes);
    }
    return section;
  });
  if(screen==='portal') {variant.sections=surface.sections;variant.background=surface.background;variant.backgroundMedia=surface.backgroundMedia;}
  else {variant.screens={...variant.screens,[screen]:surface};}
  if(addedGate) {
    variant.flow.videoGate=addedGate;
    if(!variant.screens?.video_gate) variant.screens={...variant.screens,video_gate:createScreenSurface(variant,'video_gate')};
  }
  return next;
}
