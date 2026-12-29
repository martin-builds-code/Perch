import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

test('the overhead record reset confirms, cancels, and clears through the protected endpoint', async () => {
  const hook=registerHooks({load(url,context,next) {
    if (url.endsWith('.css')) return {format:'module',source:'',shortCircuit:true};
    return next(url,context);
  }});
  const {default:Page}=await import('../src/StatisticsPage');
  const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/stats',pretendToBeVisual:true});
  const originalFetch=globalThis.fetch;
  const originalDocument=globalThis.document, originalWindow=globalThis.window, originalFormData=globalThis.FormData;
  Object.assign(globalThis,{document:dom.window.document,window:dom.window,FormData:dom.window.FormData,IS_REACT_ACT_ENVIRONMENT:true});
  const root=createRoot(document.querySelector('#root')!);
  const posts:unknown[]=[];
  let lowest:{observed:string;height_ft:number;basis:string;flight:string;aircraft_type:string;operator:null}|null={
    observed:'2026-12-29T12:00:00Z',height_ft:200,basis:'geometric',flight:'TST101',aircraft_type:'B789',operator:null,
  };
  globalThis.fetch=async (input,init)=>{
    if (init?.method==='POST') {
      assert.equal(input,'/api/stats');
      posts.push(JSON.parse(String(init.body)));
      lowest=null;
      return Response.json({cleared:true});
    }
    return Response.json({lowestEnabled:true,lowest,collecting:true,startedAt:null});
  };
  const click=async (label:string)=>{
    const button=[...document.querySelectorAll('button')].find(b=>b.textContent===label || b.getAttribute('aria-label')===label);
    assert.ok(button,label);
    await act(async()=>button.click());
  };
  try {
    await act(async()=>root.render(<Page view="/stats" />));
    assert.match(document.body.textContent!,/TST101/);
    await click('Reset lowest overhead record');
    assert.match(document.body.textContent!,/Clear current lowest-aircraft record\?/);
    await click('Cancel');
    assert.equal(posts.length,0);
    await click('Reset lowest overhead record');
    const form=document.querySelector('form')!;
    (form.elements.namedItem('capability') as HTMLInputElement).value='a'.repeat(64);
    await act(async()=>form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));
    assert.deepEqual(posts,[{capability:'a'.repeat(64)}]);
    assert.match(document.body.textContent!,/No record yet/);
  } finally {
    await act(async()=>root.unmount());
    globalThis.fetch=originalFetch;
    Object.assign(globalThis,{document:originalDocument,window:originalWindow,FormData:originalFormData,IS_REACT_ACT_ENVIRONMENT:false});
    hook.deregister();
    dom.window.close();
  }
});
