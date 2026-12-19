const fs=require('fs'),vm=require('vm'),path=require('path');
const sb={console,setTimeout,clearTimeout,setInterval,clearInterval,Math,JSON,Object,Array,String,Number,Date,Promise,
  document:{createElement:()=>({style:{},setAttribute(){},appendChild(){},click(){}}),body:{appendChild(){},removeChild(){}},getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[]},
  location:{hash:''},Blob:function(){},URL:{createObjectURL:()=>''}};
sb.window=sb;sb.globalThis=sb;
vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(__dirname,'..','public/js/core.js'),'utf8'),sb,{filename:'core.js'});
console.log('core 后 Views 存在:', !!sb.Views);
try{
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','public/js/selection-assistant.js'),'utf8'),sb,{filename:'selection-assistant.js'});
  console.log('脚本执行: OK');
  console.log('Views.selAssist 存在:', typeof sb.Views.selAssist);
  if(sb.Views.selAssist){
    const h=sb.Views.selAssist();
    console.log('渲染长度:',h.length);
    console.log('含 sa-page:', h.indexOf('sa-page')>=0);
  }
}catch(e){
  console.log('脚本异常:', e.message);
  console.log(e.stack.split('\n').slice(0,3).join('\n'));
}
