'use client';

import {createContext,useContext,useMemo,useRef,type ReactNode} from 'react';

type Answers=Record<string,unknown>;
interface DraftStore {
  select:(identity:string|null)=>void;
  read:(identity:string,defaults:Answers,allowedIds:string[])=>Answers;
  save:(identity:string,answers:Answers)=>void;
  clear:(identity:string)=>void;
}
const DraftContext=createContext<DraftStore|null>(null);
export const attendanceDraftIdentity=(meetingId:string,mac:string)=>meetingId+':'+mac.trim().toLowerCase().replace(/-/g,':');

/** One in-memory draft per loaded meeting/device. Never persists personal data. */
export function PortalAttendanceDraftProvider({children}:{children:ReactNode}){
  const draft=useRef<{identity:string|null;answers:Answers}>({identity:null,answers:{}});
  const store=useMemo<DraftStore>(()=>{
    const select=(identity:string|null)=>{if(draft.current.identity!==identity)draft.current={identity,answers:{}};};
    return {
      select,
      read:(identity,defaults,allowedIds)=>{
        select(identity);
        const saved={...defaults,...draft.current.answers};
        const answers=Object.fromEntries(allowedIds.filter(id=>Object.hasOwn(saved,id)).map(id=>[id,saved[id]]));
        draft.current.answers=answers;
        return answers;
      },
      save:(identity,answers)=>{select(identity);draft.current.answers=answers;},
      clear:(identity)=>{if(draft.current.identity===identity)draft.current.answers={};},
    };
  },[]);
  return <DraftContext.Provider value={store}>{children}</DraftContext.Provider>;
}
export const usePortalAttendanceDraft=()=>useContext(DraftContext);
