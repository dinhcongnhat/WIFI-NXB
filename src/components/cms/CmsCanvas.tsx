'use client';
import {TextEditingContext} from '@/components/renderer/EditableText';
import type {FormattedText} from '@/lib/inline-text';
import {flowNode} from '@/lib/template-document';
import React, { useState, useRef, useEffect, useCallback, forwardRef, useImperativeHandle } from 'react';
import DeviceFrame, { type DeviceFrameHandle } from './DeviceFrame';
import DocumentRenderer from '@/components/renderer/DocumentRenderer';
import { type TemplateDocumentV2, type DeviceVariant, type Viewport, type DesignNode, type DesignSection, type NodeLayout, type ScreenId, type PreviewTarget, clone, screenSurface, findNode, flattenNodes } from '@/lib/template-document';
import type { AttendanceFormPreviewState } from '@/types';
import { localDelta, resizeFromHandle, magneticLayout, type ResizeHandle } from '@/lib/cms/interaction';
export interface CmsCanvasHandle { convertSection: (sectionId: string, change?: (section: DesignSection) => void) => void }
interface CmsCanvasProps {
  document: TemplateDocumentV2; device: DeviceVariant; screen: ScreenId; previewTarget: PreviewTarget; viewport: Viewport; zoom: number; mode: 'edit' | 'simulate';
  selectedNodeId: string | null; selectedNodeIds?: string[]; selectedSectionId: string | null;
  onSelectNode: (nodeId: string | null, sectionId?: string | null, multi?: boolean) => void; onSelectSection: (sectionId: string | null) => void;
  onUpdateNodeLayout: (sectionId: string, nodeId: string, layout: NodeLayout) => void;
  onCommitGesture: (document: TemplateDocumentV2) => void;
  onDeleteNode: (sectionId: string, nodeId: string) => void; onDuplicateNode: (sectionId: string, nodeId: string) => void;
  onUpdateText: (sectionId: string, nodeId: string, text: string) => void;
  onSave: () => void; onUndo: () => void; onRedo: () => void;
  onMeasuredFitZoom?: (zoom: number) => void;
  attendancePreviewState?: AttendanceFormPreviewState;
}
const HANDLES: ResizeHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const positions: Record<ResizeHandle, React.CSSProperties> = { nw: {left:-5,top:-5,cursor:'nwse-resize'}, n:{left:'50%',top:-5,cursor:'ns-resize'}, ne:{right:-5,top:-5,cursor:'nesw-resize'}, e:{right:-5,top:'50%',cursor:'ew-resize'}, se:{right:-5,bottom:-5,cursor:'nwse-resize'}, s:{left:'50%',bottom:-5,cursor:'ns-resize'}, sw:{left:-5,bottom:-5,cursor:'nesw-resize'}, w:{left:-5,top:'50%',cursor:'ew-resize'} };
const CmsCanvas = forwardRef<CmsCanvasHandle, CmsCanvasProps>(function CmsCanvas({ document: doc, device, screen, previewTarget, viewport, zoom, mode, selectedNodeId, selectedNodeIds = [], selectedSectionId, onSelectNode, onSelectSection, onUpdateNodeLayout, onCommitGesture, onDeleteNode, onDuplicateNode, onUpdateText, onSave, onUndo, onRedo, onMeasuredFitZoom, attendancePreviewState = 'normal' }, ref) {
  const frame = useRef<DeviceFrameHandle>(null), container = useRef<HTMLDivElement>(null);
  const [frameWindow, setFrameWindow] = useState<Window | null>(null);
  const [transient, setTransient] = useState<TemplateDocumentV2 | null>(null);
  const [guides, setGuides] = useState<{ sectionId: string; x?: number; y?: number } | null>(null);
  const [editing, setEditing] = useState<{ sectionId: string; nodeId: string; text: string } | null>(null);
  const [space, setSpace] = useState(false);
  const [dragging, setDragging] = useState(false);
  const cleanup = useRef<(() => void) | null>(null);
  const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const shown = transient || doc;
  const surface = screenSurface(shown.variants[device], screen);
  function sectionElement(id: string) { return frame.current?.getIframeDocument()?.querySelector<HTMLElement>(`[data-design-section="${id}"]`); }
  function nodeElement(id: string) { return frame.current?.getIframeDocument()?.querySelector<HTMLElement>(`[data-node-id="${id}"]`); }
  /** Snapshot displayed flow geometry before switching positioning mode. */
  const convertedDocument = useCallback((sectionId: string, source: TemplateDocumentV2): TemplateDocumentV2 => {
    const next = clone(source);
    const section = screenSurface(next.variants[device], screen).sections.find(s => s.id === sectionId);
    if (!section || section.mode === 'freeform') return next;
    const el = sectionElement(sectionId);
    if (!el) return next;
    const bounds = el.getBoundingClientRect();
    for (const node of section.nodes) {
      const element = nodeElement(node.id);
      if (!element) continue;
      const box = element.getBoundingClientRect();
      node.layout = { ...node.layout, x: box.left + box.width / 2 - bounds.left - element.offsetWidth / 2, y: box.top + box.height / 2 - bounds.top - element.offsetHeight / 2, width: element.offsetWidth, height: Math.max(8, element.offsetHeight) };
    }
    section.width = bounds.width;
    section.height = Math.max(bounds.height, ...section.nodes.map(n => n.layout.y + n.layout.height));
    section.mode = 'freeform';
    return next;
  }, [device, screen]);
  useImperativeHandle(ref, () => ({ convertSection: (id, change) => { const next = convertedDocument(id, doc); const section = screenSurface(next.variants[device], screen).sections.find(s => s.id === id); if (section && (change || section.mode !== screenSurface(doc.variants[device], screen).sections.find(s => s.id === id)?.mode)) { change?.(section); onCommitGesture(next); } } }), [doc, device, screen, convertedDocument, onCommitGesture]);
  useEffect(() => () => cleanup.current?.(), []);
  useEffect(() => { cleanup.current?.(); setTransient(null); setEditing(null); }, [device, screen, mode, viewport.width, viewport.height, zoom]);

  useEffect(() => {
    const el = container.current;
    if (!el || !onMeasuredFitZoom) return;
    const calculate = () => {
      const framePadding = device === 'mobile' ? 12 : device === 'tablet' ? 16 : 10;
      const headerHeight = device === 'desktop' ? 38 : 0;
      const frameW = viewport.width + framePadding * 2;
      const frameH = viewport.height + framePadding * 2 + headerHeight;
      const availableW = Math.max(100, el.clientWidth - 48);
      const availableH = Math.max(100, el.clientHeight - 48);
      const calculated = Math.min(availableW / frameW, availableH / frameH, 1.25);
      onMeasuredFitZoom(Math.max(0.2, Math.round(calculated * 100) / 100));
    };
    calculate();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(calculate);
      observer.observe(el);
      return () => observer.disconnect();
    }
  }, [device, viewport.width, viewport.height, onMeasuredFitZoom]);
  function parentPoint(event: PointerEvent) {
    const rect = frame.current?.getIframeRect();
    const owner = (event.target as Node | null)?.ownerDocument;
    if (rect && (event.view === frame.current?.getIframeWindow() || owner === frame.current?.getIframeDocument())) return { x: rect.left + event.clientX * rect.width / viewport.width, y: rect.top + event.clientY * rect.height / viewport.height };
    return { x: event.clientX, y: event.clientY };
  }
  const startGesture = (event: React.PointerEvent, node: DesignNode, section: DesignSection, handle?: ResizeHandle) => {
    if (event.button !== 0 || node.locked || section.locked || mode !== 'edit' || space || editing) return;
    event.preventDefault(); event.stopPropagation();
    onSelectNode(node.id, section.id);
    cleanup.current?.();
    const iframeWindow = frame.current?.getIframeWindow();
    const start = parentPoint(event.nativeEvent);
    const initialFrame = frame.current?.getIframeRect();
    if (!initialFrame) return;
    const initialScroll = { x: iframeWindow?.scrollX || 0, y: iframeWindow?.scrollY || 0 };
    const base = section.mode === 'flow' ? convertedDocument(section.id, doc) : clone(doc);
    const baseSection = screenSurface(base.variants[device], screen).sections.find(s => s.id === section.id)!;
    const baseNode = findNode(baseSection.nodes, node.id)!;
    const initial = { ...baseNode.layout };
    let parentRotation = 0;
    const stack: DesignNode[] = [];
    const path = (nodes: DesignNode[]): boolean => nodes.some(n => { if (n.id === node.id) return true; stack.push(n); if (n.children && path(n.children)) return true; stack.pop(); return false; });
    path(baseSection.nodes); stack.forEach(n => { parentRotation += n.layout.rotation; });
    const parent = stack[stack.length - 1];
    const scale = initialFrame.width / viewport.width * viewport.width / baseSection.width;
    const pointerId = event.pointerId;
    const originTarget = event.currentTarget as HTMLElement;
    try { originTarget.setPointerCapture(pointerId); } catch {}
    let latest = base, changed = false, finished = false;
    const stop = (commit: boolean) => {
      if (finished) return; finished = true;
      for (const win of [window, iframeWindow]) if (win) { win.removeEventListener('pointermove', move); win.removeEventListener('pointerup', up); win.removeEventListener('pointercancel', cancel); win.removeEventListener('keydown', key); }
      window.removeEventListener('blur', cancel);
      try { if (originTarget.hasPointerCapture(pointerId)) originTarget.releasePointerCapture(pointerId); } catch {}
      cleanup.current = null; setTransient(null); setGuides(null); setDragging(false);
      if (commit && changed) onCommitGesture(latest);
    };
    const cancel = () => stop(false);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); } };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      e.preventDefault();
      const point = parentPoint(e), rect = frame.current?.getIframeRect() || initialFrame;
      const pixel = { x: point.x - start.x + initialFrame.left - rect.left + ((iframeWindow?.scrollX || 0) - initialScroll.x) * initialFrame.width / viewport.width, y: point.y - start.y + initialFrame.top - rect.top + ((iframeWindow?.scrollY || 0) - initialScroll.y) * initialFrame.height / viewport.height };
      if (!changed && Math.hypot(pixel.x, pixel.y) < 3) return;
      changed = true;
      const delta = localDelta(pixel, scale, parentRotation + (handle ? initial.rotation : 0));
      let layout: NodeLayout = handle ? resizeFromHandle(initial, delta, handle, e.shiftKey || ['image', 'logo', 'video'].includes(node.element.type)) : { ...initial, x: Math.round(initial.x + delta.x), y: Math.round(initial.y + delta.y) };
      if (!handle && !e.altKey && !layout.rotation) {
        const siblings = parent?.children || baseSection.nodes;
        const magnetic = magneticLayout(layout, siblings.filter(n => n.id !== node.id && !n.hidden).map(n => n.layout), { width: parent?.layout.width || baseSection.width, height: parent?.layout.height || baseSection.height }, 5 / Math.max(scale, .01));
        layout = magnetic.layout; if (!parentRotation) setGuides({ sectionId: section.id, ...magnetic.guides });
      } else setGuides(null);
      latest = clone(base);
      const target = screenSurface(latest.variants[device], screen).sections.find(s => s.id === section.id)!;
      const n = findNode(target.nodes, node.id)!; n.layout = layout;
      if (!parent) target.height = Math.max(target.height, layout.y + layout.height);
      setTransient(latest); setDragging(true);
    };
    const up = (e: PointerEvent) => { if (e.pointerId === pointerId) { move(e); stop(true); } };
    for (const win of [window, iframeWindow]) if (win) { win.addEventListener('pointermove', move); win.addEventListener('pointerup', up); win.addEventListener('pointercancel', cancel); win.addEventListener('keydown', key); }
    window.addEventListener('blur', cancel); cleanup.current = cancel;
  };
  useEffect(() => {
    const keyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        target?.blur?.();
        requestAnimationFrame(onSave);
        return;
      }
      if (target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName)) return;
      if (e.code === 'Space') { e.preventDefault(); setSpace(true); }
      if (e.key === 'Escape') { if (cleanup.current) cleanup.current(); else onSelectNode(null, null); return; }
      if (mode !== 'edit' || cleanup.current) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? onRedo() : onUndo(); return; }
      
      const activeIds = selectedNodeIds.length > 0 ? selectedNodeIds : selectedNodeId ? [selectedNodeId] : [];
      if (activeIds.length === 0) return;

      const s = screenSurface(doc.variants[device], screen).sections.find(sec => sec.nodes.some(n => activeIds.includes(n.id)));
      if (!s) return;

      if ((e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        for (const id of activeIds) {
          const n = findNode(s.nodes, id);
          if (n && !n.locked && n.element.type !== 'flow_content') onDeleteNode(s.id, id);
        }
        return;
      }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        for (const id of activeIds) {
          const n = findNode(s.nodes, id);
          if (n && !n.locked) onDuplicateNode(s.id, id);
        }
        return;
      }
      else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const next = s.mode === 'flow' ? convertedDocument(s.id, doc) : clone(doc);
        const section = screenSurface(next.variants[device], screen).sections.find(sec => sec.id === s.id)!;
        for (const id of activeIds) {
          const n = findNode(section.nodes, id);
          if (n && !n.locked) {
            if (e.key === 'ArrowLeft') n.layout.x -= step;
            else if (e.key === 'ArrowRight') n.layout.x += step;
            else if (e.key === 'ArrowUp') n.layout.y -= step;
            else if (e.key === 'ArrowDown') n.layout.y += step;
          }
        }
        onCommitGesture(next);
      }
    };
    const keyUp = (e: KeyboardEvent) => { if (e.code === 'Space') { setSpace(false); pan.current = null; } };
    for (const win of [window, frameWindow]) if (win) { win.addEventListener('keydown', keyDown); win.addEventListener('keyup', keyUp); }
    return () => { for (const win of [window, frameWindow]) if (win) { win.removeEventListener('keydown', keyDown); win.removeEventListener('keyup', keyUp); } };
  }, [doc, device, screen, selectedNodeId, selectedNodeIds, mode, frameWindow, convertedDocument, onSelectNode, onCommitGesture, onDeleteNode, onDuplicateNode, onSave, onUndo, onRedo]);
  const updateRichText=(id:string,field:string,value:FormattedText)=>{
    const next=clone(doc);const v=next.variants[device];let target:DesignNode|undefined;
    for(const section of screenSurface(v,screen).sections){const n=findNode(section.nodes,id);if(n)target=n;}
    for(const key of ['video_gate','attendance_gate','announcement'] as const){const n=flowNode(v,key);if(n?.id===id){const core=screenSurface(v,key).sections.flatMap(s=>s.nodes).find(n=>n.element.type==='flow_content');if(core?.locked)return;target=n;}}
    if(!target||target.locked)return;
    const el=target.element as any;
    if(!field.includes(':'))el[field]=value.text;
    el.textFormatting={...el.textFormatting,[field]:value};onCommitGesture(next);
  };
  const overlay = (node: DesignNode, section: DesignSection) => {
    if (mode !== 'edit') return null;
    const isMultiSelected = selectedNodeIds.includes(node.id);
    const selected = isMultiSelected || node.id === selectedNodeId;
    return <div data-editor-overlay={node.id} style={{ position:'absolute', inset:0, pointerEvents:selected&&!node.locked&&node.element.type==='flow_content'?'none':undefined,outline:selected ? '2px solid #2563eb' : undefined, outlineOffset:0, zIndex:selected ? 30 : 20, cursor:node.locked ? 'not-allowed' : space ? 'grab' : selected ? 'move' : 'pointer', touchAction:'none' }}
      onClick={e => { e.stopPropagation(); onSelectNode(node.id, section.id, e.ctrlKey || e.metaKey || e.shiftKey); }} onPointerDown={e => startGesture(e, node, section)}
      onDoubleClick={e=>{if(node.locked)return;e.stopPropagation();const root=e.currentTarget.parentElement;const fields=Array.from(root?.querySelectorAll<HTMLElement>('[data-rich-field]')||[]);const target=fields.find(el=>{const r=el.getBoundingClientRect();return e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom;})||fields[0];target?.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,view:frameWindow||window}));}}>
      {selected && <><span style={{pointerEvents:'auto',cursor:'move'}} onPointerDown={e=>startGesture(e,node,section)} className="absolute -top-6 left-0 whitespace-nowrap rounded bg-blue-600 px-1.5 py-0.5 text-[10px] text-white font-medium shadow-xs">{node.name} · {Math.round(node.layout.width)}×{Math.round(node.layout.height)}</span>{!node.locked && HANDLES.map(handle => <div key={handle} data-resize-handle={handle} aria-label={`Resize ${handle}`} style={{pointerEvents:'auto',position:'absolute',width:10,height:10,background:'#fff',border:'2px solid #2563eb',borderRadius:2,...positions[handle]}} onPointerDown={e => startGesture(e, node, section, handle)} />)}</>}

    </div>;
  };
  return <div ref={container} className={`relative flex h-full w-full overflow-auto bg-slate-100 ${space ? 'cursor-grab' : ''}`} style={{backgroundImage:'radial-gradient(circle at 1px 1px, #cbd5e1 1px, transparent 0)',backgroundSize:'20px 20px'}}
    onPointerDown={e => { if ((space || e.button === 1) && container.current) { e.preventDefault(); pan.current = {x:e.clientX,y:e.clientY,left:container.current.scrollLeft,top:container.current.scrollTop}; e.currentTarget.setPointerCapture(e.pointerId); } }}
    onPointerMove={e => { if (pan.current && container.current) { container.current.scrollLeft = pan.current.left - e.clientX + pan.current.x; container.current.scrollTop = pan.current.top - e.clientY + pan.current.y; } }} onPointerUp={() => { pan.current = null; }}
    onClick={() => { if (!dragging && !editing) { onSelectNode(null, null); onSelectSection(null); } }}>
    <div className="m-auto shrink-0 p-6 md:p-8" onClick={e => e.stopPropagation()}>
      <DeviceFrame ref={frame} device={device} viewport={viewport} zoom={zoom} title="Canvas thiết kế" onWindow={setFrameWindow}>
        <TextEditingContext.Provider value={mode==='edit'?updateRichText:null}><DocumentRenderer document={shown} variant={device} viewport={viewport} mode={mode} screen={screen} previewTarget={previewTarget} renderNodeOverlay={overlay} onSelectNode={onSelectNode} selectedNodeId={selectedNodeId} attendancePreviewState={attendancePreviewState} /></TextEditingContext.Provider>
        {guides && (() => { const el = sectionElement(guides.sectionId); if (!el) return null; const rect = el.getBoundingClientRect(); const section = surface.sections.find(s => s.id === guides.sectionId)!; const scale = viewport.width / section.width; return <div style={{position:'absolute',left:rect.left,top:rect.top + (frameWindow?.scrollY || 0),width:rect.width,height:rect.height,pointerEvents:'none',zIndex:50}}>{guides.x !== undefined && <div style={{position:'absolute',left:guides.x*scale,top:0,bottom:0,width:1,background:'#2563eb'}} />}{guides.y !== undefined && <div style={{position:'absolute',top:guides.y*scale,left:0,right:0,height:1,background:'#2563eb'}} />}</div>; })()}
      </DeviceFrame>
    </div>
    {dragging && <div className="fixed inset-0 z-[60]" style={{cursor:'move'}} />}
  </div>;
});
export default CmsCanvas;
