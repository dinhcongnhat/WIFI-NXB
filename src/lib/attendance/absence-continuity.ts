/** Recover the first confirmed absence after the last positive presence interval.
 * UNKNOWN observation gaps do not constitute a return to the room.
 */
export function continuousAbsenceStart(intervals:ReadonlyArray<{status:string;joinedAt:Date|string}>,current:Date|null|undefined):Date|null{
 let first:Date|null=null;
 for(const interval of [...intervals].sort((a,b)=>new Date(a.joinedAt).getTime()-new Date(b.joinedAt).getTime())){
  if(interval.status==='PRESENT')first=null;
  else if(interval.status==='ABSENT'&&!first){const at=new Date(interval.joinedAt);if(Number.isFinite(at.getTime()))first=at;}
 }
 if(current&&Number.isFinite(new Date(current).getTime())&&(!first||new Date(current)<first))return new Date(current);
 return first;
}
