export interface WarmMark {generation:string;deadline:number;sentAt:number;accepted:boolean}
export function parseWarmMark(value:string|null):WarmMark|null{try{const m=JSON.parse(value||'null');return m&&typeof m.generation==='string'&&Number.isFinite(m.deadline)&&Number.isFinite(m.sentAt)&&typeof m.accepted==='boolean'?m:null;}catch{return null;}}
export function apFloor(name:string):number|null{const marked=/(?:^|[\s-])T\s*(\d{1,2})(?:\D|$)/i.exec(name);if(marked)return Number(marked[1]);const room=/(?:^|\D)(\d{3,4})(?!\d)/.exec(name);return room?Math.floor(Number(room[1])/100):null;}
export function warmTargetRank(source:string,target:string):number{const a=apFloor(source),b=apFloor(target),publicAp=/^\s*HL\b|sảnh|sanh|phòng sách|phong sach/i.test(target);if(a===null||b===null)return 100;if(a===b)return publicAp?0:1;return Math.abs(a-b)===1?(publicAp?2:3):10+Math.abs(a-b)*2+(publicAp?0:1);}
export function shouldQueuePrewarm(mark:WarmMark|null,generation:string,deadline:number,member:boolean,now:number):boolean{
 if(!mark||mark.generation!==generation||mark.deadline!==deadline||mark.sentAt>now+5000)return true;
 if(mark.accepted&&(member||now-mark.sentAt<45000))return false;
 return mark.accepted||now-mark.sentAt>=15000;
}
