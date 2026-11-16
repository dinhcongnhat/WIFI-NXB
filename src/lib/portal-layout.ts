import type {DesignNode,DesignSection} from './template-document';
/** The editor may retain workspace below deleted blocks; guests should not scroll it. */
export function portalSectionHeight(section:DesignSection,editing=false):number {
 if(editing||section.heightMode==='fixed'||section.mode!=='freeform')return section.height;
 const visible=section.nodes.filter(node=>!node.hidden&&node.element.enabled);
 if(!visible.length)return section.height;
 const bottom=(node:DesignNode):number=>node.layout.y+Math.max(node.layout.height,...(node.children||[]).filter(child=>!child.hidden&&child.element.enabled).map(bottom));
 return Math.max(1,...visible.map(bottom))+(section.paddingY??section.padding);
}
