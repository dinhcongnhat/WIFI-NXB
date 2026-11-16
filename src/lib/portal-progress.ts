/** An estimate of waiting progress, capped until the server confirms authorization. */
export function portalProgressPercent(elapsedMs:number,phase:'loading'|'connecting'='loading'):number {
 const elapsed=Number.isFinite(elapsedMs)?Math.max(0,elapsedMs):0;
 const start=phase==='connecting'?35:12,limit=phase==='connecting'?94:90;
 return Math.min(limit,Math.floor(start+(limit-start)*(1-Math.exp(-elapsed/12000))));
}
/** Estimated stages, never completion evidence. Confirmed ready navigates immediately. */
export function portalConnectPercent(elapsedMs:number,state?:string):number {
 const floors:Record<string,number>={accepted:90,resolving:92,granting:96,confirming:98};
 const elapsed=Number.isFinite(elapsedMs)?Math.max(0,elapsedMs):0;
 return Math.min(98,Math.max(floors[state||'']||88,Math.floor(88+10*(1-Math.exp(-elapsed/1800)))));
}
/** Self-contained: usable in captive HTML responses without scripts or external assets. */
export const portalProgressStyles = `
.nxb-progress{box-sizing:border-box;min-height:100vh;min-height:100svh;display:flex;align-items:center;justify-content:center;padding:28px 20px;background:radial-gradient(ellipse at 50% 0%,#f8e8df 0,transparent 65%),#faf8f5;color:#24201f;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.nxb-progress *{box-sizing:border-box}.nxb-progress__content{width:100%;max-width:400px;text-align:center;padding:36px 26px;border:1px solid #eee5df;border-radius:28px;background:#fff;box-shadow:0 16px 56px #5d24100a}
.nxb-progress__eyebrow{font-size:11px;letter-spacing:.16em;color:#956a52;font-weight:700;text-transform:uppercase;margin:0 0 26px}
.nxb-progress__mark{display:grid;place-items:center;width:76px;height:76px;margin:0 auto 24px;border-radius:50%;background:#fff2ed;color:#b91c1c;border:7px solid #fff9f5;box-shadow:0 0 0 1px #f3e4da}
.nxb-progress__mark svg{width:32px;height:32px}.nxb-progress h1{font-size:23px;line-height:1.4;letter-spacing:-.025em;margin:0 0 12px;font-weight:650}
.nxb-progress__message{font-size:14px;line-height:1.7;color:#74665f;margin:0;min-height:70px}
.nxb-progress__numbers{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:22px 0 10px;font-size:12px;color:#8b7c73;text-align:left}
.nxb-progress__percent{font-size:24px;font-weight:650;font-variant-numeric:tabular-nums;letter-spacing:-.04em;color:#9e211c}
.nxb-progress__track{position:relative;overflow:hidden;height:7px;border-radius:8px;background:#f0e8e2;margin:0 0 18px}
.nxb-progress__bar{display:block;position:relative;height:100%;border-radius:inherit;background:linear-gradient(90deg,#a51c1c,#d44929);transition:width .45s ease}
.nxb-progress__bar:after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,transparent,#ffffff66,transparent);animation:nxb-progress-travel 1.8s ease-in-out infinite}
.nxb-progress__steps{display:flex;justify-content:space-between;gap:8px;font-size:11px;color:#a99a90;margin:0 0 28px}.nxb-progress__steps .active{color:#9e211c;font-weight:600}
.nxb-progress__brand{font-size:11px;line-height:1.5;color:#9b8b81;letter-spacing:.025em;margin:0;padding-top:20px;border-top:1px solid #f2ece7}
.nxb-progress__brand strong{font-weight:650;color:#71594b}.nxb-progress__help{display:inline-block;margin-top:24px;font-size:14px;color:#9e211c;text-underline-offset:4px}
@keyframes nxb-progress-travel{0%{transform:translateX(-100%)}100%{transform:translateX(100%)}}
@media(prefers-reduced-motion:reduce){.nxb-progress__bar{transition:none}.nxb-progress__bar:after{animation:none}}
`;
export const portalProgressMark = '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M4 12a19 19 0 0 1 24 0M8 17a12 12 0 0 1 16 0M12 22a6 6 0 0 1 8 0"/><circle cx="16" cy="27" r="1.5" fill="currentColor" stroke="none"/></svg>';
export const portalProgressBrand = 'Powered by NXBCTQGST';
