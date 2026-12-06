const {chromium}=require('playwright');
const {pathToFileURL}=require('url');
const fs=require('fs'),path=require('path');
(async()=>{
 const browser=await chromium.launch();const page=await browser.newPage({viewport:{width:430,height:932}});
 await page.goto(pathToFileURL(path.join(__dirname,'DPC-Narrated-Introduction-REVIEW.mp4')).href);
 await page.waitForFunction(()=>document.querySelector('video')?.readyState>=2);
 const result=await page.evaluate(async()=>{
  const video=document.querySelector('video');video.muted=true;await video.play();
  await new Promise(r=>setTimeout(r,1200));video.pause();
  const played=video.currentTime;const seeks=[];
  for(const t of [2,10,18,22,25,28,31,35,38,41,44,47,50,52,54,55.5,56.5,58]){
   await new Promise((resolve,reject)=>{video.onseeked=resolve;video.onerror=reject;video.currentTime=t});seeks.push(video.currentTime);
  }
  return {duration:video.duration,width:video.videoWidth,height:video.videoHeight,played,seeked:seeks,error:video.error};
 });
 if(result.played<=0||result.error)throw Error(JSON.stringify(result));
 fs.writeFileSync(path.join(__dirname,'browser-qa.json'),JSON.stringify(result,null,2));
 await browser.close();console.log(JSON.stringify(result));
})().catch(e=>{console.error(e);process.exit(1)});
