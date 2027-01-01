import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const base=process.argv[2]||'http://127.0.0.1:4173/';
const output=process.argv[3]||'artifacts/mission';
fs.mkdirSync(output,{recursive:true});
const browser=await chromium.launch({channel:process.env.STG_BROWSER_CHANNEL||'msedge',headless:true,args:['--mute-audio','--disable-background-networking']});
const games=[['desktop',1280,900,false],['tablet',820,1180,true],['phone',390,844,true],['landscape',844,390,true]];
const reports=[];
async function playing(p){
 await p.waitForFunction(()=>window.game?.scene==='gameplay'&&!window.game.isPaused&&window.game.player?.active,{},{timeout:18000});
 const skip=p.locator('#tutorial-skip');
 if(await skip.isVisible()) await skip.click();
}
async function screenshot(p,name){await p.screenshot({path:path.join(output,name+'.png')});}
async function measure(p){
 return p.evaluate(()=>{const menu=document.querySelector('#menu-screen');const r=menu.getBoundingClientRect();return {width:r.width,horizontalOverflow:menu.scrollWidth-menu.clientWidth,scrollHeight:menu.scrollHeight,clientHeight:menu.clientHeight}})
}
async function dismissLevel(p){
 const level=p.locator('#level-up');
 if(await level.isVisible()) await level.locator('.skill-card').first().click();
}
try{
 for(const [name,w,h,touch] of games){
  const page=await browser.newPage({viewport:{width:w,height:h},deviceScaleFactor:1,hasTouch:touch,isMobile:touch});
  const errors=[]; page.on('pageerror',e=>{errors.push(e.message); console.error('PAGE',name,e.message);});
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.locator('#loading-screen').waitFor({state:'hidden',timeout:30000});
  await page.locator('#menu-screen').waitFor({state:'visible'});
  const version=JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;
  assert.ok((await page.locator('#menu-version-info').textContent()).includes(version));
  const layout=await measure(page);assert.ok(layout.horizontalOverflow<=1, 'horizontal flow '+name);
  // On short screens the last button must be reachable by real scrolling, not clipped into a negative scroll origin.
  await page.locator('#btn-howto').scrollIntoViewIfNeeded(); await page.locator('#btn-howto').click();await page.locator('#howto-screen').waitFor();await page.locator('#btn-back-from-howto').click();
  await page.locator('#btn-quick-flight').scrollIntoViewIfNeeded();
  await screenshot(page,name+'-menu');
  if(name==='desktop'||name==='tablet'){
    // Complete normal configuration with real menu click sequence.
    await page.locator('#btn-start').click();
    await page.locator('#character-select .character-card:not(.locked)').first().click();
    const filter=page.locator('.faction-search');
    await filter.fill('攻速');
    assert.ok(await page.locator('#char-select .char-card').count()>0);
    await filter.fill('zzzrandomMissingFaction');
    assert.equal(await page.locator('#char-select .char-card').count(),0);
    await filter.fill('');
    await page.locator('#char-select .char-card').first().scrollIntoViewIfNeeded();
    await screenshot(page,name+'-factions');
    await page.locator('#char-select .char-card').first().click();
    await page.locator('#btn-talent-confirm').click();
    await page.locator('.loadout-confirm').click();
    await playing(page);
    assert.equal(await page.evaluate(()=>!!window.game.quickMission),false);
    // Real pause/resume and loss→menu.
    await page.keyboard.press('Escape');
    await page.locator('#pause-overlay').waitFor({state:'visible'});
    await page.locator('#btn-resume').click();
    await playing(page);
    await page.evaluate(()=>{window.game.player.active=false;});
    await page.locator('#game-over').waitFor({state:'visible',timeout:12000});
    await page.locator('#btn-menu').click();
    await page.locator('#menu-screen').waitFor({state:'visible'});
  }
  await page.locator('#btn-quick-flight').click();
  await playing(page);
  assert.equal(await page.evaluate(()=>Boolean(window.game.quickMission)),true);
  const before=await page.evaluate(()=>({x:game.player.x,y:game.player.y,mode:game.flightInputMode}));
  if(touch){
    const cdp=await page.context().newCDPSession(page);
    const x=Math.round(w*.48),y=Math.round(h*.64);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
    await page.waitForTimeout(130);
    const still=await page.evaluate(()=>({x:game.player.x,y:game.player.y}));
    assert.ok(Math.hypot(still.x-before.x,still.y-before.y)<20,'touch press should not teleport '+name);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+35,y:y-30,id:1}]});
    await page.waitForTimeout(300);
    const moved=await page.evaluate(()=>({x:game.player.x,y:game.player.y}));
    assert.ok(moved.x>before.x+18&&moved.y<before.y-18,'relative touch moves ship '+name+JSON.stringify({before,moved}));
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await page.waitForTimeout(180);
    const released=await page.evaluate(()=>({x:game.player.x,y:game.player.y}));
    assert.ok(Math.hypot(released.x-moved.x,released.y-moved.y)<16,'release should not snap');
  }else{
    await page.keyboard.down('KeyD');await page.waitForTimeout(460);await page.keyboard.up('KeyD');
    const moved=await page.evaluate(()=>({x:game.player.x,y:game.player.y}));
    assert.ok(moved.x>before.x+45,'keyboard should move right');
    await page.waitForTimeout(250);
    const released=await page.evaluate(()=>game.player.x);
    assert.ok(Math.abs(released-moved.x)<12,'keyboard release does not snap');
  }
  // Controls deck must remain clickable above both weapon/skill panels on every viewport.
  await page.locator('#hud-dash-btn').click();
  await page.locator('#tb-pause').click();
  await page.locator('#pause-overlay').waitFor({state:'visible'});
  await page.locator('#btn-resume').click();
  await playing(page);
  await page.waitForFunction(()=>game.gameTime>1100&&game.entities.length>2,{},{timeout:15000});
  await screenshot(page,name+'-combat');
  // Drive real XP and boss events in an isolated test browser, not a long manual playthrough.
  const up=await page.evaluate(()=>{const sm=window.skillManager;const previous=sm.level;sm.addXp(sm.xpNeeded-sm.xp+1);return {previous,after:sm.level}});
  assert.ok(up.after>up.previous);
  await page.locator('#level-up .skill-card').first().waitFor();
  assert.equal(await page.evaluate(()=>game.isPaused),true);
  await screenshot(page,name+'-upgrade');
  await page.locator('#level-up .skill-card').first().click();
  await playing(page);
  // Ensure real existing WaveSpawner creates a boss by Wave 3 in finite sortie.
  await page.evaluate(()=>{window.waveSpawner.waveNumber=3;});
  await page.waitForFunction(()=>game.enemies.some(e=>e.isBoss&&e.active),{},{timeout:12000});
  await page.evaluate(()=>{for(const e of game.enemies){if(e.active&&e.isBoss){e.x=300;e.y=300;}}});
  await page.waitForTimeout(1350);
  await screenshot(page,name+'-boss');
  // Use actual enemy damage/death accounting and not a fabricated settlement object.
  const bossDefeat=await page.evaluate(()=>{const e=game.enemies.find(e=>e.isBoss&&e.active);if(!e)throw Error('boss disappeared'); for(let i=0;i<80&&e.active;i++){e.takeDamage(Math.max(1e7,e.maxHp*8));}return {active:e.active,hp:e.hp,mission:game.quickMissionBossDefeated}});
  assert.equal(bossDefeat.active,false,JSON.stringify(bossDefeat));
  assert.equal(bossDefeat.mission,true,JSON.stringify(bossDefeat));
  for(let i=0;i<8;i++){await page.waitForTimeout(320);await dismissLevel(page);if(await page.locator('#game-over').isVisible())break;}
  await page.locator('#game-over').waitFor({state:'visible',timeout:14000});
  assert.match(await page.locator('#game-over .settlement-title').textContent(),/航行任务完成/);
  await page.waitForTimeout(1000);
  await screenshot(page,name+'-completed');
  await page.evaluate(()=>{window.__missionWrapper=game.addEntity;});
  await page.locator('#btn-restart').click();
  await playing(page);
  assert.ok(await page.evaluate(()=>window.__missionWrapper===game.addEntity),'new run must not accumulate wrappers');
  await page.evaluate(()=>{window.game.player.active=false});
  await page.locator('#game-over').waitFor({state:'visible',timeout:12000});
  assert.match(await page.locator('#game-over .settlement-title').textContent(),/游戏结束/);
  await page.locator('#btn-menu').click();await page.locator('#menu-screen').waitFor();
  assert.deepEqual(errors,[]);
  reports.push({name,width:w,height:h,touch,layout,levelUp:up,finiteMission:'win + replay + loss + menu',errors});
  console.log('PASS',name,JSON.stringify(reports.at(-1)));
  await page.close();
 }
 fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(reports,null,2));
} finally {await browser.close();}
