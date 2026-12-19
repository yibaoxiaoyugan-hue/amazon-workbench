const path=require('path'),fs=require('fs'),os=require('os');
process.env.LI_DATA_DIR=path.join(os.tmpdir(),'_flow'+Date.now());
const F=require(path.join(__dirname,'..','lib/selection-flow.js'));
const A=require(path.join(__dirname,'..','lib/selection-assistant.js'));
// 准备候选
A.saveCandidate({items:[
  {name:'磁吸补光灯',asin:'B1',site:'JP',score:73,price:3980,monthlySales:1280,growthRate:38,ratingsCount:86},
  {name:'麦克风收纳盒',asin:'B2',site:'JP',score:67,price:3280,monthlySales:620,growthRate:28,ratingsCount:48},
  {name:'手机摄影手柄',asin:'B3',site:'JP',score:67,price:5980,monthlySales:860,growthRate:32,ratingsCount:65}
]});
const cands=A.candidates({}).rows;
console.log('候选:',cands.map(c=>c.name).join(', '));
console.log('');

console.log('=== 市场调研 ===');
const r=F.research({candidateId:cands[0].id});
console.log('skill:',r.skill,'| status:',r.status,'| 完整度:',r.completeness+'%');
console.log('items:',r.items.length,'| missing:',r.missing.length,'项');
r.modules.forEach(m=>console.log(' ',m.status==='blocked'?'✗':(m.status==='partial'?'◐':'✓'),m.icon,m.name,'|',m.fields.length,'个字段','| 缺',m.missing.length));
console.log('');

console.log('=== 产品对比 ===');
const c=F.compare({ids:cands.map(x=>x.id)});
console.log('skill:',c.skill,'| status:',c.status);
c.items.forEach(i=>console.log(' ',i.name,'| 总分',i.score,i.grade,'| 雷达',i.dims.map(d=>d.label.slice(0,2)+':'+(d.value===null?'—':Math.round(d.value))).join(' ')));
console.log('结论:',c.conclusion.join(' / '));
console.log('');

console.log('=== 选品决策（无成本数据）===');
const d=F.decision({candidateId:cands[0].id});
console.log('status:',d.status,'| 分数:',d.score,'| 结论:',d.verdict.label);
console.log('missing:',d.missing.slice(0,3).join('; '));
console.log('可提交审批:',d.approval.canSubmit);
console.log('');

console.log('=== 选品决策（有完整成本）===');
const d2=F.decision({candidateId:cands[0].id,profitInput:{
  price:3980,purchaseCost:850,firstLegCost:180,fbaFee:420,commissionRate:0.15,
  adCostPerUnit:350,returnRate:0.05,lossRate:0.02,moq:500,budget:50000}});
console.log('status:',d2.status,'| 分数:',d2.score,'| 结论:',d2.verdict.label);
console.log('利润:',d2.profit.ok?('贡献 ¥'+d2.profit.unit.contribution+' / '+(d2.profit.unit.margin*100).toFixed(1)+'%'):d2.profit.error);
console.log('可提交审批:',d2.approval.canSubmit);
try{fs.rmSync(process.env.LI_DATA_DIR,{recursive:true,force:true})}catch(e){}
