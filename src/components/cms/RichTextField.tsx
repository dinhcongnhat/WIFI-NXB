'use client';
import EditableText,{TextEditingContext} from '@/components/renderer/EditableText';
export default function RichTextField({element,field,label,onUpdate}:{element:any;field:string;label?:string;onUpdate:(fn:(element:any)=>void)=>void}){
 const attributes:Record<string,string>={};const keys:Record<string,string>={nameLabel:'name-label',namePlaceholder:'name-placeholder',departmentLabel:'department-label',departmentPlaceholder:'department-placeholder'};if(keys[field])attributes['data-gate-attendance-'+keys[field]]='true';
 return <div {...attributes} className="cms-rich-field rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-800 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100"><TextEditingContext.Provider value={(_id,key,value)=>onUpdate(el=>{el[key]=value.text;el.textFormatting={...el.textFormatting,[key]:value};})}><EditableText id={element.id} field={field} text={element[field]||''} formatting={element.textFormatting} label={label}/></TextEditingContext.Provider><p className="mt-2 select-none text-[10px] text-slate-400">Chọn chữ để định dạng · Ctrl/Cmd B, I, U</p></div>;
}
