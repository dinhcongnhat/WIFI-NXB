import type {NodeLayout} from '@/lib/template-document';
export type Matrix = [number,number,number,number,number,number];
export interface Point {x:number;y:number}
export const IDENTITY:Matrix=[1,0,0,1,0,0];
export function multiply(a:Matrix,b:Matrix):Matrix{return [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];}
export function invert(m:Matrix):Matrix{const d=m[0]*m[3]-m[1]*m[2];if(!Number.isFinite(d)||Math.abs(d)<1e-12)throw new Error('Không thể đổi tọa độ của lớp có kích thước bằng 0.');return [m[3]/d,-m[1]/d,-m[2]/d,m[0]/d,(m[2]*m[5]-m[3]*m[4])/d,(m[1]*m[4]-m[0]*m[5])/d];}
export function point(m:Matrix,p:Point):Point{return{x:m[0]*p.x+m[2]*p.y+m[4],y:m[1]*p.x+m[3]*p.y+m[5]};}
export function layoutMatrix(l:NodeLayout):Matrix{const a=l.rotation*Math.PI/180,c=Math.cos(a),s=Math.sin(a);return[c,s,-s,c,l.x+l.width/2-c*l.width/2+s*l.height/2,l.y+l.height/2-s*l.width/2-c*l.height/2];}
export function transformLayout(l:NodeLayout,m:Matrix):NodeLayout{const t=multiply(m,layoutMatrix(l));const w=l.width*Math.hypot(t[0],t[1]),h=l.height*Math.hypot(t[2],t[3]);const center=point(t,{x:l.width/2,y:l.height/2});return{x:center.x-w/2,y:center.y-h/2,width:w,height:h,rotation:Math.atan2(t[1],t[0])*180/Math.PI};}
export function corners(l:NodeLayout):Point[]{const m=layoutMatrix(l);return[{x:0,y:0},{x:l.width,y:0},{x:l.width,y:l.height},{x:0,y:l.height}].map(p=>point(m,p));}
export function bounds(layouts:NodeLayout[]){const p=layouts.flatMap(corners);if(!p.length)return{x:0,y:0,width:0,height:0};const x=Math.min(...p.map(p=>p.x)),y=Math.min(...p.map(p=>p.y));return{x,y,width:Math.max(...p.map(p=>p.x))-x,height:Math.max(...p.map(p=>p.y))-y};}
/** Full local-border-box -> owner-window client matrix, preserving ancestor rotation.
 * Bounding rect supplies translation only; linear terms come from DOMMatrix, never
 * from the axis-aligned width of a rotated bounding rectangle. */
export function elementMatrix(el:HTMLElement):Matrix{
 const win=el.ownerDocument.defaultView!;let linear:Matrix=[1,0,0,1,0,0];
 for(let n:HTMLElement|null=el;n;n=n.parentElement){const style=win.getComputedStyle(n);if(style.transform&&style.transform!=='none'){const m=new win.DOMMatrix(style.transform);linear=multiply([m.a,m.b,m.c,m.d,0,0],linear);}}
 const box=el.getBoundingClientRect();const c=[{x:0,y:0},{x:el.offsetWidth,y:0},{x:0,y:el.offsetHeight},{x:el.offsetWidth,y:el.offsetHeight}].map(p=>point(linear,p));
 linear[4]=box.left-Math.min(...c.map(p=>p.x));linear[5]=box.top-Math.min(...c.map(p=>p.y));return linear;
}
export function clientToLocal(el:HTMLElement,p:Point):Point{return point(invert(elementMatrix(el)),p);}
export function hostToFrame(frame:HTMLIFrameElement,p:Point):Point{const local=clientToLocal(frame,p);return{x:local.x-frame.clientLeft,y:local.y-frame.clientTop};}
export function isTyping(target:EventTarget|null):boolean{const el=target as HTMLElement|null;return !!el?.closest?.('input,textarea,select,[contenteditable="true"],[role="textbox"]');}
