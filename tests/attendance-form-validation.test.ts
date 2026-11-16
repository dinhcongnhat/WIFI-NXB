import { describe, expect, it } from 'vitest';
import { validateAttendanceAnswers } from '@/lib/attendance/portal-submission';
import type { FormFieldDefinition } from '@/types/attendance';
const field = (type: FormFieldDefinition['type'], extra: Partial<FormFieldDefinition> = {}): FormFieldDefinition => ({id:'value',type,label:'Thông tin',required:false,...extra});
const validate = (value: unknown, definition: FormFieldDefinition) => validateAttendanceAnswers({value}, [definition], 'name', 'id');
describe('published attendance form answers',()=>{
 it.each([
  ['text','Nguyễn Văn A',{}],['textarea','Nội dung\nnhiều dòng',{}],['number','12.5',{}],['email','a@example.com',{}],['phone','0901234567',{}],['date','2026-11-11',{}],['select','A',{options:['A','B']}],['radio','B',{options:['A','B']}],['checkbox',true,{}],['checkbox',['A','B'],{options:['A','B']}],
 ] as const)('accepts the renderer value for %s', (type,value,extra)=>{expect(validate(value,field(type,{...extra,options:'options' in extra?[...extra.options]:undefined}))).toEqual({value});});
 it.each([
  ['text',4,{}],['textarea',{},{}],['number','Infinity',{}],['number','NaN',{}],['email','invalid',{}],['phone','not a phone',{}],['phone','1234',{}],['date','2026-02-30',{}],['select','forged',{options:['A']}],['radio',true,{options:['A']}],['checkbox','true',{}],['checkbox',['A','A'],{options:['A']}],['checkbox',['other'],{options:['A']}],['text','long',{maxLength:3}],
 ] as const)('rejects invalid %s values', (type,value,extra)=>{expect(()=>validate(value,field(type,{...extra,options:'options' in extra?[...extra.options]:undefined}))).toThrow();});
 it('preserves optional untouched controls and enforces required checkboxes',()=>{
  expect(validateAttendanceAnswers({},[field('text')],'name','id')).toEqual({});
  expect(validate('',field('checkbox',{options:['A']}))).toEqual({value:''});
  expect(()=>validate(false,field('checkbox',{required:true}))).toThrow();
 });
 it('bounds display names and identifiers and keeps field errors for the mobile form',()=>{
  expect(()=>validateAttendanceAnswers({value:'x'.repeat(257)},[field('text')],'value','id')).toThrow();
  try{validate('',field('text',{required:true}));throw new Error('Accepted missing field');}catch(error){expect(error).toMatchObject({status:422,extra:{fieldErrors:{value:expect.any(String)}}});}
 });
});
