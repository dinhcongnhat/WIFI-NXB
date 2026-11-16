/** Structured text only: no saved HTML, links, images, scripts or CSS strings. */
export interface TextRun { text:string; bold?:boolean; italic?:boolean; underline?:boolean; color?:string }
export interface FormattedText {text:string;runs:TextRun[]}
export type TextFormatting=Record<string,FormattedText>;
export function safeTextRuns(text:string,value:unknown):TextRun[]{
 if(!value||typeof value!=='object')return [{text}];
 const v=value as FormattedText;
 if(v.text!==text||!Array.isArray(v.runs)||v.runs.length>2000)return [{text}];
 const runs=v.runs.filter(r=>r&&typeof r.text==='string').map(r=>({text:r.text,...(typeof r.bold==='boolean'?{bold:r.bold}:{}),...(typeof r.italic==='boolean'?{italic:r.italic}:{}),...(typeof r.underline==='boolean'?{underline:r.underline}:{}),...(/^#[0-9a-f]{6}$/i.test(r.color||'')?{color:r.color}:{})}));
 return runs.map(r=>r.text).join('')===text?runs:[{text}];
}
export function readEditableText(root:HTMLElement):FormattedText {
 const runs:TextRun[]=[];
 function walk(node:Node,marks:Omit<TextRun,'text'>={}){
  if(node.nodeType===3){if(node.textContent)runs.push({text:node.textContent,...marks});return;}
  if(node.nodeType!==1)return;const el=node as HTMLElement,tag=el.tagName;
  if(['SCRIPT','STYLE','IFRAME','OBJECT'].includes(tag))return;
  if(tag==='BR'){runs.push({text:'\n',...marks});return;}
  if(['DIV','P'].includes(tag)&&runs.length&&!runs.at(-1)!.text.endsWith('\n'))runs.push({text:'\n'});
  const next={...marks};if(el.style.fontWeight==='normal'||el.style.fontWeight&&Number(el.style.fontWeight)<=500)next.bold=false;if(el.style.fontStyle==='normal')next.italic=false;if(el.style.textDecoration==='none')next.underline=false;if(['B','STRONG'].includes(tag)||Number(el.style.fontWeight)>=600)next.bold=true;
  if(['I','EM'].includes(tag)||el.style.fontStyle==='italic')next.italic=true;
  if(tag==='U'||el.style.textDecoration.includes('underline'))next.underline=true;
  const color=el.getAttribute('color')||el.style.color;
  if(color){const rgb=color.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);const hex=rgb?'#'+rgb.slice(1).map(n=>Number(n).toString(16).padStart(2,'0')).join(''):color;if(/^#[0-9a-f]{6}$/i.test(hex))next.color=hex;}
  node.childNodes.forEach(child=>walk(child,next));
 }
 root.childNodes.forEach(node=>walk(node));
 const text=runs.map(r=>r.text).join('').slice(0,10000);return {text,runs:safeTextRuns(text,{text,runs})};
}
