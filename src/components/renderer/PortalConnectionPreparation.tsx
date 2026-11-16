'use client';
import React, {createContext,useContext,useEffect,useMemo,type ReactNode} from 'react';
import {createPreparedPortalConnect} from '@/lib/portal-prepared-connect';
const AdvertisementContext=createContext(false);
export const usePortalAdvertisementCompleted=()=>useContext(AdvertisementContext);
const Context=createContext<ReturnType<typeof createPreparedPortalConnect>|null>(null);
export function PortalConnectionPreparation({scopeKey,children,advertisementCompleted=false}:{scopeKey:string;children:ReactNode;advertisementCompleted?:boolean}){
 const preparation=useMemo(()=>createPreparedPortalConnect(),[scopeKey]);
 useEffect(()=>()=>preparation.clear(),[preparation]);
 return <Context.Provider key={scopeKey} value={preparation}><AdvertisementContext.Provider value={advertisementCompleted}>{children}</AdvertisementContext.Provider></Context.Provider>;
}
export function usePortalConnectionPreparation(){
 const shared=useContext(Context),own=useMemo(()=>createPreparedPortalConnect(),[]);
 useEffect(()=>()=>own.clear(),[own]);
 return shared??own;
}
