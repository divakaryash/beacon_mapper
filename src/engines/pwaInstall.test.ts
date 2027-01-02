import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPwaInstallController} from '../models/pwaInstall.js';

function browser({standalone=false,ios=false,legacy=false}={}) {
    const win=Object.assign(new EventTarget(),{navigator:{standalone:ios},document:new EventTarget()});
    const media=Object.assign(new EventTarget(),{matches:standalone});
    if(legacy){media.addListener=fn=>EventTarget.prototype.addEventListener.call(media,'change',fn);media.removeListener=fn=>EventTarget.prototype.removeEventListener.call(media,'change',fn);media.addEventListener=undefined;media.removeEventListener=undefined;}
    win.matchMedia=()=>media;
    const controller=createPwaInstallController(win);
    function offer(outcome='accepted',failure=false) {
        const event=new Event('beforeinstallprompt',{cancelable:true});
        let calls=0;
        Object.assign(event,{prompt:()=>{calls++;return failure?Promise.reject(new Error('prompt failed')):Promise.resolve();},userChoice:Promise.resolve({outcome})});
        win.dispatchEvent(event);
        return {event,calls:()=>calls};
    }
    return {win,media,controller,offer};
}

test('early Android install event is retained and consumed once on the user gesture',async()=>{
    const {controller,offer}=browser();
    assert.equal(controller.available(),false);
    const prompt=offer();
    assert.equal(prompt.event.defaultPrevented,true);
    assert.equal(controller.available(),true);
    let notified=0;const unsubscribe=controller.subscribe(()=>notified++);
    const choice=controller.install();
    assert.equal(prompt.calls(),1);assert.equal(controller.available(),false);
    assert.equal(await choice,'accepted');
    await controller.install();assert.equal(prompt.calls(),1);
    assert.ok(notified>0);unsubscribe();controller.destroy();
});

test('dismissal or prompt failure requires a fresh event before retry',async()=>{
    const {controller,offer}=browser();
    offer('dismissed');assert.equal(await controller.install(),'dismissed');
    assert.equal(controller.available(),false);
    offer('accepted',true);await assert.rejects(controller.install(),/prompt failed/);
    assert.equal(controller.available(),false);
    offer();assert.equal(controller.available(),true);controller.destroy();
});

test('appinstalled hides promotions for the remainder of the page session',()=>{
    const {win,controller,offer}=browser();offer();
    win.dispatchEvent(new Event('appinstalled'));
    assert.equal(controller.available(),false);
    offer();assert.equal(controller.available(),false);controller.destroy();
});

test('Android standalone and iOS navigator.standalone suppress install UI',()=>{
    for(const options of [{standalone:true},{ios:true}]){
        const {controller,offer}=browser(options);offer();
        assert.equal(controller.available(),false);controller.destroy();
    }
});

test('display mode and restored Safari page updates hide a previously available prompt',()=>{
    for(const legacy of [false,true]){
        const {win,media,controller,offer}=browser({legacy});offer();
        media.matches=true;media.dispatchEvent(new Event('change'));
        assert.equal(controller.available(),false);
        media.matches=false;offer();assert.equal(controller.available(),true);
        win.navigator.standalone=true;win.dispatchEvent(new Event('pageshow'));
        assert.equal(controller.available(),false);
        controller.destroy();
    }
});

import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

test('production registration respects secure context, base path, load and idle scheduling',async()=>{
    const source=(await readFile(new URL('../pwa.js',import.meta.url),'utf8'))
        .replace('export function registerPwa','function registerPwa').replaceAll('import.meta.env.BASE_URL',JSON.stringify('/beacon-mapper/'));
    for(const secure of [true,false]){
        const calls=[];const events=new Map();let idle;
        const context={navigator:{serviceWorker:{register:(...args)=>{calls.push(args);return Promise.resolve();}}},
            window:{isSecureContext:secure,requestIdleCallback:callback=>{idle=callback;},addEventListener:(name,callback)=>events.set(name,callback)},
            document:{readyState:'loading'},console};
        vm.runInNewContext(`${source}\nregisterPwa();`,context);
        assert.equal(calls.length,0);
        if(!secure){assert.equal(events.size,0);continue;}
        events.get('load')();assert.equal(calls.length,0);idle();
        assert.equal(calls.length,1);
        assert.equal(calls[0][0],'/beacon-mapper/sw.js');
        assert.equal(calls[0][1].scope,'/beacon-mapper/');
        assert.equal(calls[0][1].updateViaCache,'none');
    }
});
