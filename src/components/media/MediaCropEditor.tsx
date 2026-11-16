'use client';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Crop, RotateCcw, X } from 'lucide-react';

export interface MediaCrop { zoom: number; posX: number; posY: number; objectFit: 'cover' | 'contain' | 'fill' }
export const defaultMediaCrop: MediaCrop = { zoom: 1, posX: 0, posY: 0, objectFit: 'cover' };
export default function MediaCropEditor({ src, video = false, value, aspect = '16/9', frameWidth = 390, onApply }: { src: string; video?: boolean; value: Partial<MediaCrop>; aspect?: string; frameWidth?: number; onApply: (value: MediaCrop) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<MediaCrop>(defaultMediaCrop);
  const dialog = useRef<HTMLDialogElement>(null);
  const frame=useRef<HTMLDivElement>(null);
  const [previewWidth,setPreviewWidth]=useState(460);
  useEffect(()=>{if(!open||!frame.current)return;const el=frame.current;const update=()=>setPreviewWidth(el.clientWidth);update();const observer=new ResizeObserver(update);observer.observe(el);return()=>observer.disconnect();},[open]);
  const scale=previewWidth/Math.max(1,frameWidth);
  const drag = useRef<{ x: number; y: number; px: number; py: number; scale: number } | null>(null);
  useEffect(() => { if (open) dialog.current?.showModal(); }, [open]);
  const css: React.CSSProperties = { width: '100%', height: '100%', objectFit: draft.objectFit, objectPosition: `calc(50% + ${draft.posX*scale}px) calc(50% + ${draft.posY*scale}px)`, transform: `scale(${draft.zoom})`, pointerEvents: 'none', display: 'block' };
  const ratio = /^\d+(?:\.\d+)?[/:]\d+(?:\.\d+)?$/.test(aspect) ? aspect.replace(':', '/') : '16/9';
  return <><button type="button" disabled={!src} onClick={() => { setDraft({zoom:value.zoom??1,posX:value.posX??0,posY:value.posY??0,objectFit:value.objectFit??(video?'contain':'cover')}); setOpen(true); }} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"><Crop size={16} />Cắt & căn khung</button>
    {open && createPortal(<dialog ref={dialog} aria-labelledby="media-crop-title" onCancel={() => setOpen(false)} className="m-auto w-[min(680px,calc(100vw-24px))] max-h-[95dvh] overflow-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/60">
      <header className="mb-4 flex items-center justify-between gap-4"><div><h2 id="media-crop-title" className="font-semibold">Cắt & căn khung {video ? 'video' : 'ảnh'}</h2><p className="mt-1 text-xs text-slate-500">Kéo hình để căn vị trí. File gốc được giữ nguyên.</p></div><button type="button" aria-label="Đóng công cụ cắt" onClick={() => setOpen(false)}><X size={20} /></button></header>
      <div ref={frame} className="mx-auto w-full max-w-[460px] touch-none overflow-hidden rounded-lg bg-slate-900" style={{ aspectRatio: ratio, maxWidth: `min(460px, calc(45dvh * ${ratio.split('/').map(Number).reduce((a,b)=>a/b)}))` }} data-crop-preview
        onPointerDown={e => { const el = e.currentTarget; el.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, px: draft.posX, py: draft.posY, scale: Math.max(1,frameWidth)/el.clientWidth/draft.zoom }; }}
        onPointerMove={e => { const start = drag.current; if (!start) return; setDraft(d => ({ ...d, posX: Math.round(Math.max(-1000, Math.min(1000, start.px + (e.clientX - start.x)*start.scale))), posY: Math.round(Math.max(-1000, Math.min(1000, start.py + (e.clientY - start.y)*start.scale))) })); }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        {video ? <video src={src} muted playsInline preload="metadata" style={css} /> : <img src={src} alt="Khung cắt đang chỉnh" draggable={false} style={css} />}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-xs font-medium">Hiển thị<select aria-label="Kiểu cắt" value={draft.objectFit} onChange={e => setDraft(d => ({ ...d, objectFit: e.target.value as MediaCrop['objectFit'] }))} className="mt-1 block w-full rounded-md border border-slate-300 p-2"><option value="cover">Phủ kín khung</option><option value="contain">Hiện toàn bộ</option><option value="fill">Kéo giãn theo khung</option></select></label>
      <label className="text-xs font-medium">Thu phóng · {Math.round(draft.zoom * 100)}%<input aria-label="Thu phóng media" type="range" min="1" max="4" step="0.01" value={draft.zoom} onChange={e => setDraft(d => ({ ...d, zoom: Number(e.target.value) }))} className="mt-3 block w-full" /></label>
      {(['posX', 'posY'] as const).map((key, i) => <label key={key} className="text-xs font-medium">{i === 0 ? 'Vị trí ngang' : 'Vị trí dọc'}<input aria-label={i === 0 ? 'Vị trí cắt ngang' : 'Vị trí cắt dọc'} type="number" min={-1000} max={1000} value={draft[key]} onChange={e => setDraft(d => ({ ...d, [key]: Math.max(-1000, Math.min(1000, Number(e.target.value))) }))} className="mt-1 block w-full rounded-md border border-slate-300 p-2" /></label>)}</div>
      <footer className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" onClick={() => setDraft(defaultMediaCrop)} className="mr-auto inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"><RotateCcw size={14} />Đặt lại</button><button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm">Hủy</button><button type="button" onClick={() => { onApply(draft); setOpen(false); }} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Áp dụng khung cắt</button></footer>
    </dialog>, document.body)}
  </>;
}
