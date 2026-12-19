const http=require('http');
function get(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9337,path:p},r=>{let b='';r.on('data',d=>b+=d);r.on('end',()=>res(JSON.parse(b)));}).on('error',rej);});}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const list=await get('/json/list');const page=list.find(t=>t.type==='page');
 const ws=new WebSocket(page.webSocketDebuggerUrl);let id=0;const pend={};const errs=[];
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);
   if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.text+' '+(m.params.exceptionDetails.exception&&m.params.exceptionDetails.exception.description||''));
   if(m.id&&pend[m.id]){pend[m.id](m);delete pend[m.id];}});
 await new Promise(r=>ws.addEventListener('open',r));
 const send=(method,params)=>new Promise(r=>{const i=++id;pend[i]=r;ws.send(JSON.stringify({id:i,method,params:params||{}}));});
 const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});return r.result.result.value;};
 await send('Network.enable');await send('Network.setCacheDisabled',{cacheDisabled:true});
 await send('Page.enable');await send('Runtime.enable');
 const views=['home','monitor','ai-assistant','competitor-monitor','listing','keyword-monitor','inventory','analytics','launch','research','selection','agent-center','ai-apps','ai-logs','data','modelconfig','settings'];
 for(const v of views){
   errs.length=0;
   await send('Page.navigate',{url:'http://127.0.0.1:3131/index.html?t='+Date.now()+'#'+v});
   await wait(1300);
   const info=await ev('({view:App.view,txt:document.getElementById("view-root").innerText.slice(0,60),bad:(document.getElementById("view-root").innerText.indexOf("渲染失败")>=0||document.getElementById("view-root").innerText.indexOf("模块建设中")>=0),sw:document.getElementById("sidebar").offsetWidth,nav:document.querySelectorAll("[data-nav]").length})');
   console.log(v.padEnd(20), 'view='+info.view, 'sw='+info.sw, 'nav='+info.nav, info.bad?'BAD':'ok', 'errs='+errs.length);
   if(info.bad) console.log('   ',info.txt.replace(/\n/g,' / '));
   if(errs.length) console.log('   ',errs.slice(0,2).join(' | ').slice(0,300));
 }
 ws.close();process.exit(0);
})().catch(e=>{console.error('FAIL',e.message);process.exit(1);});
