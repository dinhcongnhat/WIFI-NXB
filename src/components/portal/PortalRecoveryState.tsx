'use client';

interface PortalRecoveryStateProps {
  title:string;
  message:string;
  busy?:boolean;
  retry?:()=>void;
  portalUrl?:string;
}

/** Discovery is read-only. These actions reload the Portal, never submit consent. */
export default function PortalRecoveryState({title,message,busy=false,retry,portalUrl}:PortalRecoveryStateProps){
  return <main className="flex min-h-screen min-h-[100svh] items-center justify-center bg-slate-50 px-5 py-8">
    <section aria-labelledby="portal-recovery-title" className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
      <div aria-hidden="true" className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-blue-50 text-blue-700">
        <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className="h-7 w-7"><path d="M4 12a19 19 0 0 1 24 0M8 17a12 12 0 0 1 16 0M12 22a6 6 0 0 1 8 0"/><circle cx="16" cy="27" r="1.5" fill="currentColor" stroke="none"/></svg>
      </div>
      <h1 id="portal-recovery-title" className="text-xl font-semibold leading-7 text-slate-900">{title}</h1>
      <p role={busy?'status':'alert'} aria-live={busy?'polite':'assertive'} className="mt-3 break-words text-base leading-6 text-slate-600">{message}</p>
      {busy&&<div aria-hidden="true" className="mx-auto mt-5 h-6 w-6 animate-spin rounded-full border-2 border-slate-200 border-t-blue-600 motion-reduce:animate-none"/>}
      <p className="mt-5 text-sm leading-6 text-slate-500">{portalUrl?'Giữ kết nối với WiFi này. Nếu điện thoại không tự hiện trang đăng nhập, hãy mở lại trang WiFi bằng nút bên dưới.':'Giữ kết nối với WiFi này trong khi trang đăng nhập đang tải.'}</p>
      {retry&&<button type="button" onClick={retry} className="mt-5 min-h-12 w-full rounded-lg bg-blue-600 px-4 py-3 font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">Thử lại</button>}
      {portalUrl&&<a href={portalUrl} className="mt-3 flex min-h-12 w-full items-center justify-center rounded-lg border border-slate-300 px-4 py-3 font-semibold text-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">Mở lại trang WiFi</a>}
    </section>
  </main>;
}
