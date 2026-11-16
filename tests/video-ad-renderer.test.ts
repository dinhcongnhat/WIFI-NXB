import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it} from 'vitest';
import {RenderElement} from '@/components/renderer/PortalRenderer';
import {PortalConnectionPreparation} from '@/components/renderer/PortalConnectionPreparation';
import {createNode} from '@/lib/template-document';
it('requires one ad wait per flow rather than another connect button wait after video completion',()=>{
 const element=createNode('connect_button').element;
 Object.assign(element,{countdownEnabled:true,countdownSeconds:5});
 const render=(complete:boolean)=>renderToStaticMarkup(React.createElement(PortalConnectionPreparation,{scopeKey:'session',advertisementCompleted:complete,children:React.createElement(RenderElement,{element:element as any,params:{},isPreview:true})}));
 expect(render(false)).toContain('data-connect-countdown="5"');
 expect(render(true)).toContain('data-connect-countdown="0"');
 expect(render(true)).not.toContain('Bỏ qua quảng cáo sau 5s');
});
