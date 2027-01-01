import {chromium} from 'playwright-core';
import fs from 'node:fs';
const base=process.argv[2]||'http://127.0.0.1:4173/';
const b=await chromium.launch({channel:process.env.STG_BROWSER_CHANNEL||'msedge',headless:true,args:['--mute-audio']});
let samples=[];
try{
 const p=await b.newPage({viewport:{width:1280,height:900}});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(base);await p.locator('#loading-screen').waitFor({state:'hidden'});
 await p.locator('#btn-quick-flight').click();await p.waitForFunction(()=>game.scene==='gameplay'&&!game.isPaused,{}, {timeout:15000});
 if(await p.locator('#tutorial-skip').isVisible())await p.locator('#tutorial-skip').click();
 const start=Date.now();let chosen=0;
 while(Date.now()-start<100000){
  const state=await p.evaluate(()=>{const g=game;const r=g.canvas.getBoundingClientRect();const enemies=g.enemies.filter(e=>e.active&&e.y>=0&&e.y<g.height*.72&&e.type!=='obstacle').sort((a,b)=>b.y-a.y);const close=g.enemyBullets?.filter(b=>b.active&&Math.abs(b.y-g.player.y)<80&&Math.abs(b.x-g.player.x)<40)||[];const aim=(enemies.find(e=>e.isBoss)||enemies[0])?.x||g.width/2;const dest=close.length?(g.player.x>g.width/2?g.width*.25:g.width*.75):Math.max(28,Math.min(g.width-28,aim));
  return {frame:{x:r.left+g.gameOffsetX+dest*g.gameScale,y:r.top+g.gameOffsetY+g.height*.79*g.gameScale},scene:g.scene,phase:g.isPaused,time:g.gameTime,kills:g.kills,score:g.score,wave:window.waveSpawner?.waveNumber,level:window.skillManager?.level,hp:g.player?.hp,entities:g.entities.length};});
  if(await p.locator('#game-over').isVisible())break;
  if(await p.locator('#level-up .skill-card').first().isVisible()){await p.locator('#level-up .skill-card').first().click();chosen++;}
  if(await p.locator('#pause-overlay').isVisible())await p.locator('#btn-resume').click();
  if(await p.locator('#in-run-shop').isVisible()){
    const proceed=p.getByRole('button',{name:/继续|关闭商店/}).last();
    if(await proceed.isVisible()) await proceed.click();
  }
  if(!state.phase)await p.mouse.move(state.frame.x,state.frame.y,{steps:3});
  if(samples.length===0||state.time-samples.at(-1).time>2000){samples.push(state);console.log(state.time,state.wave,state.kills,state.score,state.level,state.hp);}
  await p.waitForTimeout(200);
 }
 await p.waitForTimeout(1200);
 fs.mkdirSync('artifacts',{recursive:true});
 await p.screenshot({path:'artifacts/mission-natural.png'});
 fs.writeFileSync('artifacts/mission-natural.json',JSON.stringify({samples,chosen,errors},null,2));
 const final=await p.evaluate(()=>({time:game.gameTime,kills:game.kills,score:game.score,wave:window.waveSpawner?.waveNumber,level:window.skillManager?.level,hp:game.player?.hp,scene:game.scene}));
 fs.writeFileSync('artifacts/mission-natural.json',JSON.stringify({samples,chosen,final,errors},null,2));
 if(errors.length||final.kills===0||final.scene!=='gameOver') throw Error('Natural sortie did not reach settlement: '+JSON.stringify({chosen,errors,last:samples.at(-1)}));
 console.log('natural sortie observed',JSON.stringify({chosen,final,errors}));
}finally{await b.close();}
