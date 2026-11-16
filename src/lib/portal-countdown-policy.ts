import {isTemplateDocumentV2,visibleNodes,type DeviceVariant} from './template-document';
import {readConnectCountdown} from './connect-countdown';
/** Only the signed published device layout can opt a connect element into preparation. */
export function publishedCountdownAllowed(layout:unknown,device:DeviceVariant,id:string):boolean{
 if(!id||id.length>200)return false;
 if(isTemplateDocumentV2(layout))return layout.variants[device]?.sections.filter(section=>!section.hidden).some(section=>visibleNodes(section.nodes).some(node=>(node.id===id||node.element.id===id)&&node.element.type==='connect_button'&&readConnectCountdown(node.element).enabled))??false;
 const elements=(layout as {elements?:unknown})?.elements;
 return Array.isArray(elements)&&elements.some(element=>element&&element.id===id&&element.type==='connect_button'&&element.enabled===true&&readConnectCountdown(element).enabled);
}
