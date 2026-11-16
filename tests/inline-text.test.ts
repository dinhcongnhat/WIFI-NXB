import {describe,it,expect} from 'vitest';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {safeTextRuns} from '../src/lib/inline-text';
import {TextRuns} from '../src/components/renderer/EditableText';
import {createDocument,clone} from '../src/lib/template-document';
import {syncDeviceChanges} from '../src/lib/cms/device-sync';
describe('safe inline formatting',()=>{
 it('preserves mixed selection marks and explicit normal weight',()=>{const runs=[{text:'Mời '},{text:'đại biểu',bold:true,color:'#b91c1c'},{text:' dự họp',bold:false,underline:true}];expect(safeTextRuns('Mời đại biểu dự họp',{text:'Mời đại biểu dự họp',runs})).toEqual(runs);});
 it('drops stale markup when a legacy plain field changes',()=>{expect(safeTextRuns('Mới',{text:'Cũ',runs:[{text:'Cũ',bold:true}]})).toEqual([{text:'Mới'}]);});
 it('rejects mismatched or unbounded runs and unsafe colors',()=>{expect(safeTextRuns('A',{text:'A',runs:[{text:'B',bold:true}]})).toEqual([{text:'A'}]);expect(safeTextRuns('A',{text:'A',runs:[{text:'A',color:'url(javascript:alert(1))'}]})).toEqual([{text:'A'}]);expect(safeTextRuns('A',{text:'A',runs:Array(2001).fill({text:''})})).toEqual([{text:'A'}]);});
 it('escapes markup as text, including hostile stored formatting properties',()=>{const html=renderToStaticMarkup(React.createElement(TextRuns,{text:'<img src=x onerror=alert(1)>',format:{text:'<img src=x onerror=alert(1)>',runs:[{text:'<img src=x onerror=alert(1)>',bold:true,style:'position:fixed',onClick:'alert(1)'}]}}));expect(html).toContain('&lt;img');expect(html).not.toContain('<img');expect(html).not.toContain('position:fixed');});
 it('synchronizes text runs with linked device content',()=>{const before=createDocument(),after=clone(before);const gate=after.variants.mobile.flow.videoGate!;Object.assign(gate.element,{dialogMessage:'Xin chào',textFormatting:{dialogMessage:{text:'Xin chào',runs:[{text:'Xin ',bold:true},{text:'chào'}]}}});syncDeviceChanges(before,after,'mobile','content');expect(after.variants.tablet.flow.videoGate!.element).toMatchObject({dialogMessage:'Xin chào',textFormatting:{dialogMessage:{text:'Xin chào'}}});});
});
