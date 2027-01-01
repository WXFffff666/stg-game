import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const base = process.argv[2] || 'http://127.0.0.1:4173/';
const version = JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;
const browser = await chromium.launch({ channel: process.env.STG_BROWSER_CHANNEL || 'msedge', headless: true, args:['--mute-audio'] });
const results=[];
async function state(p){return p.evaluate(()=>({paused:game.isPaused, shop:!!window._shopState?.open,time:game.gameTime,level:!!window._isLevelingUp, sceneStack:window.sceneStack.active, keys:[...game.flightKeys],x:game.player.x,y:game.player.y}));}
async function pauseInvariant(p){const a=await state(p);await p.waitForTimeout(200);const b=await state(p);assert.equal(b.paused,true);assert.equal(a.time,b.time);}
try {
 for(const [name,w,h,touch] of [['desktop',1280,900,false],['tablet',820,1180,true],['phone',390,844,true],['landscape',844,390,true]]){
  const p=await browser.newPage({viewport:{width:w,height:h},hasTouch:touch,isMobile:touch});const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto(base); await p.locator('#loading-screen').waitFor({state:'hidden'}); assert.ok((await p.locator('#menu-version-info').textContent()).includes(version));
  await p.locator('#btn-quick-flight').click();await p.waitForFunction(()=>game.scene==='gameplay'&&!game.isPaused);if(await p.locator('#tutorial-skip').isVisible())await p.locator('#tutorial-skip').click();
  await p.keyboard.press('b');await p.locator('#in-run-shop').waitFor();assert.equal((await state(p)).shop,true,'B opens once');await pauseInvariant(p);
  await p.keyboard.down('b');await p.keyboard.down('b');await p.keyboard.up('b');assert.equal((await state(p)).shop,false,'B closes once despite repeat');assert.equal((await state(p)).paused,false);
  await p.keyboard.press('b');await p.keyboard.press('Escape');assert.equal((await state(p)).shop,false,'ESC closes shop');assert.equal((await state(p)).paused,false,'ESC must not additionally pause');
  await p.keyboard.press('i');await p.locator('#backpack-screen').waitFor();await pauseInvariant(p);await p.keyboard.press('Escape');assert.equal((await state(p)).paused,false,'backpack escape');
  await p.keyboard.press('f');await p.locator('#fusion-screen').waitFor();await pauseInvariant(p);await p.keyboard.press('Escape');assert.equal((await state(p)).paused,false,'fusion escape');
  await p.keyboard.press('c');await p.locator('#status-panel').waitFor();await pauseInvariant(p);await p.keyboard.press('Escape');assert.equal((await state(p)).paused,false,'status escape');
  await p.keyboard.press('p');await p.locator('#pause-overlay').waitFor();await p.keyboard.press('c');await p.locator('#status-panel').waitFor();await p.keyboard.press('Escape');await pauseInvariant(p);await p.locator('#btn-resume').click();await p.waitForFunction(()=>!game.isPaused);assert.equal((await state(p)).sceneStack,'gameplay');
  await p.evaluate(()=>skillManager.addXp(skillManager.xpNeeded-skillManager.xp+1));await p.locator('#level-up').waitFor();await p.keyboard.press('p');await p.keyboard.press('b');await p.keyboard.press('Escape');await pauseInvariant(p);assert.equal((await state(p)).level,true);await p.locator('#level-up .skill-card').first().click();await p.waitForFunction(()=>!game.isPaused);
  await p.keyboard.down('p');await p.waitForTimeout(70);await p.keyboard.down('p');await p.keyboard.up('p');await pauseInvariant(p);await p.locator('#btn-resume').click();await p.waitForFunction(()=>!game.isPaused);
  await p.keyboard.down('KeyD');await p.waitForTimeout(100);await p.evaluate(()=>window.dispatchEvent(new Event('resize')));const a=await state(p);await p.waitForTimeout(140);const b=await state(p);assert.ok(b.x>a.x+15,'same geometry resize cannot stop held key');await p.keyboard.up('KeyD');
  // Dispatch actual CDP touch input, then deliver resize notifications without rotating the emulator.
  if(touch){const c=await p.context().newCDPSession(p);const x=Math.floor(w*.45),y=Math.floor(h*.61);await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});await c.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+12,y:y-10,id:1}]});await p.waitForTimeout(80);const t1=await state(p);await p.evaluate(()=>window.dispatchEvent(new Event('resize')));await c.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+35,y:y-25,id:1}]});await p.waitForTimeout(100);const t2=await state(p);assert.ok(t2.x>t1.x+12&&t2.y<t1.y-8,'same resize cannot drop drag');await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
  // Simulate a browser hiding the document, not an OS focus change; no real user page is touched.
  await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});await pauseInvariant(p);await p.evaluate(()=>{delete document.hidden;});await p.locator('#btn-resume').click();await p.waitForFunction(()=>!game.isPaused);
  assert.deepEqual(errors,[]);results.push({name,checks:11,errors});console.log(name,'PASS',JSON.stringify(results.at(-1)));await p.close();
 }
 fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/v6.0.1-controls.json',JSON.stringify(results,null,2));
}finally{await browser.close();}
