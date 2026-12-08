import {detailViews,chartDestination,metricDestination} from './navigation.mjs';
import {operationsCsv} from './operations-csv.mjs';
const $=s=>document.querySelector(s),esc=x=>String(x??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),num=(x,n=0)=>x==null?'—':Number(x).toLocaleString('zh-CN',{maximumFractionDigits:n}),date=x=>x?new Date(x).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'—';
const groups=[['数据总览','overview',[]],['用户','users',[['用户概览与转化','users'],['用户列表明细','user-details'],['用户分层与 Agent 使用','agents'],['Agent 创建模式','agent-creation'],['用户资金与盈亏','funds'],['用户余额与分配','user-balances']]],['订单','orders',[['用户订单概览','orders'],['订单明细','order-list'],['成交与结算','executions'],['失败与异常','failures']]],['平台模型','platform',[['平台模型概览','platform'],['模型下单明细','platform-orders'],['模型盈亏分析','platform-pnl'],['模型盈亏明细','platform-pnl-details']]],['市场与赛事','events',[['市场概览','events'],['单场分析','event-analysis'],['T-30 盘口复盘','t30-review']]],['分析与信号','analyses',[['共享模型分析','analyses']]]];
const names=Object.fromEntries(groups.flatMap(([n,id,children])=>[[id,n],...children.map(([n,id])=>[id,n])]));
const navigationView=()=>{const view=location.hash.slice(1).split('?')[0];return view==='user-list'?'agents':view==='signals'?'analyses':names[view]?view:'overview';};
let state={view:navigationView(),range:'7d',page:1,filters:{},sort:'',direction:'desc'},data,requestId=0,abort;
const collapsedGroups=Object.fromEntries(groups.filter(([, ,children])=>children.length).map(([,id,children])=>[id,!children.some(([,view])=>view===state.view)]));
function renderNav(){
 $('#nav').innerHTML=groups.map(([name,id,children])=>children.length?`<div class="nav-group"><div class="nav-group-heading"><button class="nav-group-toggle nav-group-label" data-nav-toggle="${id}" aria-expanded="${!collapsedGroups[id]}" aria-controls="nav-children-${id}"><span>${esc(name)}</span><span aria-hidden="true">${collapsedGroups[id]?'▸':'▾'}</span></button></div><div id="nav-children-${id}" ${collapsedGroups[id]?'hidden':''}>${children.map(([n,key])=>`<a class="nav-sub" href="#${key}" data-nav="${key}">${esc(n)}</a>`).join('')}</div></div>`:`<a href="#${id}" data-nav="${id}">${esc(name)}</a>`).join('');
 document.querySelectorAll('[data-nav]').forEach(a=>a.classList.toggle('active',a.dataset.nav===state.view));
}
$('#nav').addEventListener('click',e=>{const b=e.target.closest('[data-nav-toggle]');if(!b)return;const id=b.dataset.navToggle;collapsedGroups[id]=!collapsedGroups[id];renderNav();$('#nav').querySelector(`[data-nav-toggle="${id}"]`).focus();});
renderNav();
$('#subtitle').remove();$('.eyebrow').remove();$('.aside-bottom small').textContent='运营数据中心 · v2.0';$('.timezone').textContent='北京时间 UTC+8';
$('#source').insertAdjacentHTML('beforebegin','<form id="filters" class="ops-filters ops-filters-inline"></form><div id="scope" class="ops-scope"></div>');
const tooltip=document.body.appendChild(Object.assign(document.createElement('div'),{className:'ops-tooltip'}));
function params(){
 if (state.view === 'user-balances') {
  const params = new URLSearchParams({view: state.view, page: state.page, direction: state.direction, range: state.range === '30d' ? '30d' : '7d'});
  if (state.sort) params.set('sort', state.sort);
  if (state.filters.q) params.set('q', state.filters.q);
  return params;
 }
 const p=new URLSearchParams({view:['event-analysis','t30-review'].includes(state.view)?'events':state.view,range:state.range,page:state.page,direction:state.direction});if(state.sort)p.set('sort',state.sort);if(state.range==='custom'){p.set('from',$('#from').value);p.set('to',$('#to').value);}Object.entries(state.filters).forEach(([k,v])=>{for(const value of Array.isArray(v)?v:[v])if(value!=='')p.append(k,value);});p.delete('singleEvent');if(state.view==='t30-review'){p.delete('q');p.set('singleEvent','1');}if(state.view==='events')p.set('excludeUnattributed','1');else p.delete('excludeUnattributed');return p;}
const marketName=value=>{
 if(value==null||value==='')return '未分类';
 const name=String(value).trim(),key=name.toLowerCase().replace(/[\s-]+/g,'_');
 return ({english_premier_league:'英超',premier_league:'英超',epl:'英超',unknown:'未分类',other:'其他'})[key]||name;
};
const attributionLabel=value=>({UNATTRIBUTED:'待归属成交流水',CONFLICT:'归属冲突',ATTRIBUTED:'已归属',PARTIAL:'盈亏数据不完整',RECORDED:'已收录流水可计算','未归属成交':'待归属成交流水'}[value]||value);
function attributionNotice(){if(!['funds','platform','platform-pnl','platform-pnl-details','quality'].includes(state.view)&&!(state.view==='executions'&&state.filters.attribution?.includes('PENDING')))return '';return `<div class="note attribution-note"><strong>数据口径说明</strong>${['funds','platform-pnl-details'].includes(state.view)&&!state.filters.attribution?.includes('PENDING')?'<p>完整性筛选仅影响此明细表。待归属笔数包含所选截止时间前的历史流水（含成交及结算），按流水标识去重；点击后自动扩展起始日期。仅有待归属流水时盈亏显示 —，不作为零盈亏统计。</p>':''}<p>待归属成交流水：已获取交易流水，但尚未准确关联订单、Agent 或模型。待归属及归属冲突流水暂不计入正式成交和盈亏汇总，不表示成交失败或资金丢失。</p><p>盈亏数据不完整（PARTIAL）：当前金额仅覆盖已归属且可计算部分，可能缺少归属、历史成本或手续费信息，不代表账户完整净盈亏，也不是订单部分成交。</p></div>`;}
const chartLabel=(c,r)=>c.filter==='market'||c.labelType==='market'?marketName(r[c.label]):c.labelType==='strategy'?businessLabel(r[c.label]):attributionLabel(r[c.label]);
const creationModeLabel=value=>({QUICK:'Quick',PRO:'Pro',UNKNOWN:'未记录'}[value]||value);
const labels={creationMode:'首次创建模式',coverage:'盈亏明细完整性',cohortStep:'注册后7日行为',registeredFrom:'注册起始日',registeredTo:'注册截止日',registrationGroup:'注册人群',liveState:'当前实盘状态',agentBand:'Agent 数量',market:'市场',model:'模型',status:'订单状态',strategy:'仓位策略',stage:'用户阶段',bound:'绑定状态',side:'成交方向',agent:'Agent',q:'搜索',owner:'用户',event:'赛事',min:'请求金额下限',max:'请求金额上限'};
function filters(){const v=state.view;let keys=['market','model'];if(['overview','users','user-list','user-details','agents','funds'].includes(v))keys=['stage','bound'];if(['user-list','user-details','agents'].includes(v))keys.push('agentBand');if(v==='funds')keys.push('market');if(['orders','order-list','failures','platform','platform-orders','platform-pnl','platform-pnl-details'].includes(v))keys.push('status','strategy');if(v==='agents')keys.push('liveState');if(v==='executions')keys.push('side');if(['signals','analyses'].includes(v))keys=['model'];if(['quality','user-balances'].includes(v))keys=[];if(v==='agent-creation')keys=['creationMode'];

 $('#filters').innerHTML=(['funds','platform-pnl-details'].includes(v)&&!state.filters.attribution?.includes('PENDING')?`<label class="ops-search">盈亏明细完整性<select name="coverage">${[['','全部'],['RECORDED','完整'],['PARTIAL','不完整']].map(([value,label])=>`<option value="${value}" ${(state.filters.coverage?.[0]||'')===value?'selected':''}>${label}</option>`).join('')}</select></label>`:'')+keys.map(key=>{const values=(state.filters[key]||[]).filter(Boolean),name=value=>key==='creationMode'?creationModeLabel(value):key==='market'?marketName(value):value==='true'?(key==='liveState'?'已开启':'已绑定'):value==='false'?(key==='liveState'?'未开启':'未绑定'):value;return `<div class="ops-filter-field"><span id="filter-label-${key}">${labels[key]}</span><details class="ops-select" data-filter-key="${key}"><summary aria-labelledby="filter-label-${key} filter-value-${key}"><span id="filter-value-${key}" data-filter-value>${values.length?esc(values.map(name).join('、')):'请选择'}</span><i aria-hidden="true"></i></summary><div class="ops-select-menu">${(data.options[key]||[]).map(value=>`<label><input type="checkbox" name="${key}" value="${esc(value)}" ${values.includes(value)?'checked':''}><span>${esc(name(value))}</span></label>`).join('')||'<span class="ops-option-empty">暂无可选数据</span>'}</div></details></div>`;}).join('')+`<label class="ops-search">搜索<input name="q" value="${esc(state.filters.q||'')}" placeholder="${v==='user-balances'?'用户邮箱或 Predict 地址':v==='agent-creation'?'Agent 名称、ID 或用户邮箱':'用户、订单、Agent 或记录'}"></label><button type="submit" class="button filter-apply">应用筛选</button><button type="button" class="button" data-clear>清空筛选</button>`;
 $('#scope').style.display='none';$('#scope').innerHTML='';

}
function savedViews(){try{return JSON.parse(localStorage.getItem('arena-views')||'[]').filter(v=>v.view===state.view);}catch{return [];}}
function metricValue(metric) {
 if (state.view === 'user-balances' && metric.unit === 'USDT') return formatUsdtBalance(metric.value);
 if (state.view === 'platform' && metric.value != null && metric.unit === 'USDT') {
  return Number(metric.value).toLocaleString('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2});
 }
 return num(metric.value, metric.unit === 'USDT' || metric.unit === '%' ? 2 : 0);
}
function cards(){if(!data.metrics.length)return '';return `<div class="cards${state.view==='platform'?' platform-summary':state.view==='user-balances'?' user-balances-summary':state.view==='agent-creation'?' agent-creation-summary':''}">${data.metrics.map((m,i)=>{const target=m.value!=null&&(m.destination||metricDestination(state.view,m.key));return `<${target?'button':'div'} class="card${target?' metric-link':''}" ${target?`data-metric="${i}" aria-label="查看${esc(m.label)}明细"`:''}><div class="card-label">${esc(m.label)}${m.definition?`<span class="metric-definition" tabindex="0" role="note" title="${esc(m.definition)}" aria-label="${esc(m.definition)}">ⓘ</span>`:''}${target?'<span>查看明细 ↗</span>':''}</div><div class="number">${esc(metricValue(m))} <em>${esc(m.unit)}</em></div>${m.secondary?`<div class="card-secondary">${esc(m.secondary.label)} <strong>${num(m.secondary.value,2)}${esc(m.secondary.unit)}</strong></div>`:state.view==='platform'?'<div class="card-secondary" aria-hidden="true"></div>':''}${m.showComparison===false?'':`<div class="ops-delta ${m.change?.direction>0?'up':m.change?.direction<0?'down':'flat'}">${esc(state.view==='platform'?(m.key==='modelCount'?'当前数量':`较上期 ${m.change?.text||'—'}`):(m.change?.text||'—'))}</div>`}<div class="card-note">${esc(m.note||(data.previous?'较上一等长周期':'累计范围'))}</div></${target?'button':'div'}>`;}).join('')}</div>`;}

const trendBarModes={};let orderTrendMetric='volume',eventPage=1;
const businessLabel=x=>({FILLED:'已成交',FAILED:'失败',PENDING:'处理中',SUBMITTED:'已提交',PARTIALLY_FILLED:'部分成交',CANCELLED:'已取消',FIXED:'固定金额',FIXED_AMOUNT:'固定金额',FRACTIONAL_KELLY:'分数凯利',VOL_TARGET:'波动率目标',BUY:'买入',SELL:'卖出'}[x]||x);
function registrationPanel(c,index){
 const orderTrend=c.type==='orderTrend';if(orderTrend)c={...c,key:orderTrendMetric,unit:orderTrendMetric==='volume'?'USDT':'笔',previousKey:c.previousKey?(orderTrendMetric==='volume'?'previousVolume':'previousOrders'):null};
 const comparison=c.type==='comparison',isAmount=c.key==='volume',isOrders=c.key==='filled',key=c.key,title=orderTrend?'订单与成交趋势':isOrders?'每日成交订单数':c.type==='trend'||comparison?c.title:isAmount?'每日成交额趋势':'每日新增注册趋势',unit=c.unit||'人',digits=isAmount?2:0,registrationBars=comparison||isOrders||!!trendBarModes[state.view+':'+(orderTrend?'orderTrend':key)];
 const rows=c.rows,w=720,h=320,left=60,right=28,top=30,bottom=50,plot=w-left-right,base=h-bottom;
 const values=rows.flatMap(r=>[r[key],c.previousKey?r[c.previousKey]:null,c.secondKey?r[c.secondKey]:null]).filter(v=>v!=null).map(Number),raw=Math.max(1,...values),step=Math.max(1,Math.ceil(raw/4)),max=step*4;
 const x=i=>left+(i+.5)*plot/Math.max(1,rows.length),y=v=>base-Number(v)/max*(base-top),path=key=>{let active=false;return rows.map((r,i)=>{if(r[key]==null){active=false;return '';}const p=`${active?'L':'M'} ${x(i)} ${y(r[key])}`;active=true;return p;}).join(' ');};
 const ticks=Array.from({length:5},(_,i)=>`<line x1="${left}" x2="${w-right}" y1="${y(i*step)}" y2="${y(i*step)}" stroke="#dfe8dc" stroke-dasharray="4 5"/><text x="${left-12}" y="${y(i*step)+4}" text-anchor="end">${i*step}</text>`).join('');
 const paired=comparison?rows.map((r,i)=>{const bw=Math.min(14,plot/rows.length*.26);return [['executed','#8fa882',-bw],['traded','#2d7952',0]].map(([k,color,offset])=>`<rect x="${x(i)+offset}" y="${y(r[k])}" width="${bw}" height="${base-y(r[k])}" rx="2" fill="${color}"/>`).join('');}).join(''):'';
 const current=comparison?paired:registrationBars?rows.map((r,i)=>r[key]==null?'':`<rect x="${x(i)-Math.min(16,plot/rows.length*.3)}" y="${y(r[key])}" width="${Math.min(32,plot/rows.length*.6)}" height="${base-y(r[key])}" rx="3" fill="#2d7952"/>`).join(''):`<path d="${path(key)}" fill="none" stroke="#2d7952" stroke-width="3"/>${rows.map((r,i)=>r[key]==null?'':`<circle cx="${x(i)}" cy="${y(r[key])}" r="4" fill="#2d7952"/>`).join('')}`;
 const hits=rows.map((r,i)=>{const tip=comparison?`${r.date}\n\n当日下单Agent（订单创建日）：${num(r.executed)}个\n\n当日成交Agent（实际成交日）：${num(r.traded)}个\n（当日创建：${num(r.both)}个，非当日创建：${num(r.tradedWithoutNewOrder)}个）`:`${r.date}\n${c.type==='trend'?'下单 Agent':orderTrend&&!isAmount?'本期下单订单':isOrders?'成交订单':isAmount?'本期成交金额':'本期新增注册'}：${num(r[key],digits)} ${unit}${c.previousKey?'\n上期按天对齐：'+num(r[c.previousKey],digits)+' '+unit:''}`;return `<g class="registration-day" data-linked-date="${esc(r.date)}"><rect class="registration-hit" x="${c.timeScale?(i?(px(i-1)+px(i))/2:left):left+i*plot/rows.length}" y="${top}" width="${c.timeScale?(i===rows.length-1?w-right:(px(i)+px(i+1))/2)-(i?(px(i-1)+px(i))/2:left):plot/rows.length}" height="${base-top+30}" fill="transparent" data-tip="${esc(tip)}" data-drill-chart="${index}" data-drill-row="${i}" tabindex="0" role="button" aria-label="${esc(tip)}"/><line class="registration-guide" x1="${x(i)}" x2="${x(i)}" y1="${top}" y2="${base}" stroke="#8ea18e" stroke-dasharray="3 3" pointer-events="none"/></g>`;}).join('');
 const skip=state.range==='7d'?1:state.range==='30d'?2:Math.max(1,Math.ceil(rows.length/10));
 const dates=rows.map((r,i)=>i%skip===0||i===rows.length-1?`<text x="${x(i)}" y="${base+24}" text-anchor="middle">${Number(r.date.slice(5,7))}/${Number(r.date.slice(8))}</text>`:'').join('');
 return `<section class="panel registration-panel" data-registration-panel="${index}"><div class="panel-head"><h2>${title}</h2>${orderTrend?`<select class="button" data-order-trend="${index}" aria-label="趋势指标"><option value="volume" ${isAmount?'selected':''}>成交额</option><option value="orders" ${!isAmount?'selected':''}>订单数</option></select>`:''}${isOrders||comparison?'':`<button class="button" data-registration-toggle="${index}">${registrationBars?'切换折线':'切换柱状'}</button>`}</div><div class="registration-legend"><span class="${comparison?'order-series':''}">${comparison?'■ 当日下单 Agent':isOrders?'订单按唯一 ID 去重':'— 本期'}</span>${comparison?'<span class="trade-series">■ 当日成交 Agent</span>':c.previousKey?'<span>┄ 上期按天对齐</span>':''}</div>${values.length?`<div class="ops-chart"><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${title}"><text x="${left-12}" y="16">${esc(c.axis||(isOrders||orderTrend&&!isAmount?'订单数':isAmount?'USDT':'人数'))}</text>${ticks}${c.previousKey?`<path d="${path(c.previousKey)}" fill="none" stroke="#a6b6a0" stroke-width="2" stroke-dasharray="5 5"/>`:''}${current}${dates}<text x="${w-right}" y="${h-5}" text-anchor="end">日期</text>${hits}</svg></div>`:`<div class="empty">${key==='registered'?'暂无注册数据，请检查 Clerk 连接':'暂无可用数据'}</div>`}${comparison&&c.note?`<p class="agent-comparison-note">${esc(c.note)}</p>`:''}<p>来源：${esc(c.source||(orderTrend&&!isAmount?'PG 用户订单 · 按创建时间':isAmount||isOrders?'PG 已归属用户成交 · 买入与卖出':'Clerk 当前可见账号'))} · ${esc(rows[0]?.date||'—')} — ${esc(rows.at(-1)?.date||'—')} · 日粒度</p></section>`;
}

function progressTip(c,r){return `${businessLabel(chartLabel(c,r))}：${num(r.value,c.unit==='USDT'?2:0)} ${c.unit}${r.agentTotal!=null?'\n用户占比：'+num(r.percentage,1)+'%\nAgent 总数：'+num(r.agentTotal)+' 个':''}${r.users!=null?'\n成交用户：'+num(r.users)+' 人\n有成交订单：'+num(r.filled)+' 笔\n本期创建订单：'+num(r.orders)+' 笔\n当前失败率：'+num(r.rate,2)+'%':''}`;}
function overviewProgressPanel(c,index){
 const funnel=c.type==='funnel',rows=c.rows,max=funnel?Number(rows[0]?.value||0):Math.max(0,...rows.map(r=>Number(r.value||0))),known=rows.some(r=>r.value!=null);
 let loss=null;if(funnel&&known&&max>0){for(let i=1;i<rows.length;i++){const value=Number(rows[i-1].value)-Number(rows[i].value);if(value>0&&(!loss||value>loss.value))loss={from:rows[i-1].name,to:rows[i].name,value};}}
 return `<section class="panel overview-progress"><h2>${esc(c.title)}</h2><p>${esc(funnel?(c.note||'成熟注册批次 · 注册后 7 日 · 同一批用户'):c.note||'所选周期内成交额 · USDT')}</p><div class="overview-progress-rows">${known&&rows.length?rows.map((r,i)=>`<div class="overview-progress-row"><div><span>${esc(businessLabel(chartLabel(c,r)))}</span><strong>${num(r.value,c.unit==='USDT'?2:0)} ${c.unit}</strong></div><${!c.filter?'div':'button'} class="overview-progress-track" data-tip="${esc(progressTip(c,r))}" ${!c.filter?'':`data-drill-chart="${index}" data-drill-row="${i}" aria-label="查看 ${esc(businessLabel(chartLabel(c,r)))}"`}><i style="width:${max?Math.max(0,Number(r.value||0)/max*100):0}%"></i></${!c.filter?'div':'button'}></div>`).join(''):'<div class="empty">暂无可用数据</div>'}</div>${funnel&&!c.currentSnapshot?`<p class="overview-funnel-note">${!known?'Clerk 数据不可用，无法计算注册批次。':!max?(c.currentSnapshot?'本期暂无注册用户。':`当前无成熟样本，${num(c.observing)} 人观察中。`):loss?`最大流失：${esc(loss.from)} → ${esc(loss.to)}，减少 ${num(loss.value)} 人。`:'各已知步骤暂无流失。'}<br>历史开启实盘时间缺失，暂不纳入。</p>`:''}</section>`;
}
function qualityAttrs(r,index,i){return r.dataQuality?.incomplete?`data-quality-chart="${index}" data-quality-row="${i}"`:'';}
function trendHoverAttrs(c,index,i){return c.linkedHover?`data-trend-chart="${index}" data-trend-row="${i}" data-linked-date="${esc(c.rows[i].date)}"`:'';}
function modelRecordPie(c,index){
 const items=c.rows.filter(r=>Number(r[c.key])>0),total=items.reduce((n,r)=>n+Number(r[c.key]),0);
 if(!total)return '<div class="empty">暂无记录</div>';
 const palette=['#397bf1','#8959e9','#18b1a2','#f78b26','#e44396','#08a75c','#11a6c2','#8495ac'];
 let angle=-Math.PI/2;
 const slices=items.map((r,i)=>{const share=Number(r[c.key])/total,start=angle;angle+=share*Math.PI*2;const mid=(start+angle)/2,name=String(chartLabel(c,r)).split('/').at(-1),lines=name.match(/.{1,26}/gu)||['未记录'];return {r,share,start,end:angle,mid,side:Math.cos(mid)>=0?1:-1,lines,height:(lines.length+1)*16+12,color:palette[i%palette.length]};});
 const sides=[-1,1].map(side=>slices.filter(s=>s.side===side).sort((a,b)=>Math.sin(a.mid)-Math.sin(b.mid)));
 const w=900,h=Math.max(380,...sides.map(side=>side.reduce((n,s)=>n+s.height,0)+40)),cx=w/2,cy=h/2,radius=138;
 const point=(a,r=radius)=>[cx+r*Math.cos(a),cy+r*Math.sin(a)];
 for(const side of sides){let bottom=20;for(const s of side){s.y=Math.max(bottom,cy+Math.sin(s.mid)*(radius+25)-s.height/2);bottom=s.y+s.height;}let end=h-20;for(let i=side.length-1;i>=0;i--){const s=side[i];s.y=Math.min(s.y,end-s.height);end=s.y;}}
 const attrs=s=>`data-tip="${esc(chartLabel(c,s.r))}：${num(s.r[c.key])} 条 / ${num(s.share*100,1)}%" data-drill-chart="${index}" data-drill-row="${c.rows.indexOf(s.r)}" tabindex="0" role="button" aria-label="${esc(chartLabel(c,s.r))}，${num(s.r[c.key])} 条，占 ${num(s.share*100,1)}%，查看明细"`;
 const wedges=slices.map(s=>{const a=point(s.start),b=point(s.end),opposite=point(s.start+Math.PI),path=s.share>.999999?`M ${a} A ${radius} ${radius} 0 1 1 ${opposite} A ${radius} ${radius} 0 1 1 ${a}`:`M ${cx} ${cy} L ${a} A ${radius} ${radius} 0 ${s.share>.5?1:0} 1 ${b} Z`;return `<path d="${path}" fill="${s.color}" stroke="white" stroke-width="1.5" ${attrs(s)}/>`;}).join('');
 const labels=slices.map(s=>{const a=point(s.mid),b=point(s.mid,radius+12),anchor=s.side>0?650:250,yy=s.y+(s.height-12)/2;return `<g class="model-record-pie-label" ${attrs(s)}><polyline points="${a} ${b} ${cx+s.side*(radius+38)},${yy} ${anchor-s.side*8},${yy}" fill="none" stroke="${s.color}" stroke-width="1.5"/><text x="${anchor}" y="${s.y+13}" text-anchor="${s.side>0?'start':'end'}" style="fill:${s.color};font-size:13px">${s.lines.map((line,i)=>`<tspan x="${anchor}" dy="${i?16:0}">${esc(line)}</tspan>`).join('')}<tspan x="${anchor}" dy="16" font-weight="600">${num(s.share*100,1)}%</tspan></text></g>`;}).join('');
 return `<div class="model-record-pie"><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="模型记录数占比">${wedges}${labels}</svg></div>`;
}
function chart(c,index){const rows=c.rows;if(!rows.length||rows.every(r=>c.seriesKeys?c.seriesKeys.every(k=>r[k]==null):r[c.key]==null)&&!rows.some(r=>r.dataQuality?.incomplete))return '<div class="empty">暂无可用数据</div>';
 const seriesLabel=key=>c.seriesLabelType==='market'?marketName(c.seriesLabels?.[key]||key):(c.seriesLabels?.[key]||key.split('/').at(-1));
 const colors=['#397bf1','#8959e9','#18b1a2','#f78b26','#e44396','#08a75c','#11a6c2','#8495ac'];
 const seriesColor=(key,i)=>c.seriesColors?.[key]||colors[i%colors.length];
 if(c.type==='pie'&&c.filter==='model')return modelRecordPie(c,index);
 if(c.type==='pie'){const items=rows.filter(r=>Number(r[c.key])!==0),total=items.reduce((n,r)=>n+Math.abs(Number(r[c.key])),0);if(!total)return `<div class="empty">${c.unit==='条'?'暂无记录':'暂无非零盈亏'}</div>`;let angle=0;return `<div class="ops-pie"><svg viewBox="0 0 240 240" aria-label="${esc(c.title)}">${items.map((r,i)=>{const v=Math.abs(Number(r[c.key]))/total,start=angle;angle+=v*2*Math.PI;const p=a=>[120+95*Math.cos(a),120+95*Math.sin(a)],a=p(start),b=p(angle),mid=p(start+Math.PI);const path=v>.999999?`M ${a} A 95 95 0 1 1 ${mid} A 95 95 0 1 1 ${a}`:`M 120 120 L ${a} A 95 95 0 ${v>.5?1:0} 1 ${b} Z`;return `<path d="${path}" fill="${colors[i%colors.length]}" ${c.filter?`data-drill-chart="${index}" data-drill-row="${rows.indexOf(r)}" tabindex="0" role="button" aria-label="查看${esc(chartLabel(c,r))}明细"`:""} data-tip="${esc(chartLabel(c,r))}：${num(r[c.key],c.unit==='条'?0:2)} ${esc(c.unit)} / ${num(v*100,1)}%"/>`;}).join('')}</svg><div>${items.map((r,i)=>`<p style="color:${colors[i%colors.length]}">${esc(chartLabel(c,r))} · ${num(Math.abs(Number(r[c.key]))/total*100,1)}%</p>`).join('')}</div>`;}
 const line=['line','multi','timeBars'].includes(c.type),barMode=line&&(c.type==='timeBars'||c.barMode),w=650,h=line?260:Math.max(200,rows.length*33+65),left=line?70:190,right=45,top=24,bottom=45,values=rows.flatMap(r=>c.seriesKeys?c.seriesKeys.map(k=>Number(r[k]||0)):[Number(r[c.key]||0),...(c.previousKey?[Number(r[c.previousKey]||0)]:[])]),min=Math.min(0,...values),max=c.integerTicks?Math.max(4,Math.ceil(Math.max(0,...values)/4)*4):Math.max(1,...values),span=max-min,plot=w-left-right;
 const x=v=>left+(v-min)/span*plot,y=v=>h-bottom-(v-min)/span*(h-top-bottom),px=i=>c.timeScale&&rows.length>1?left+(new Date(rows[i].date)-new Date(rows[0].date))/(new Date(rows.at(-1).date)-new Date(rows[0].date))*plot:left+(i+.5)*plot/rows.length;
 const tip=r=>`${chartLabel(c,r)}：${c.key==='netAllocated'?formatUsdtBalance(r[c.key]):num(r[c.key],2)} ${c.unit}${c.previousKey?'\n上期对齐：'+num(r[c.previousKey],2)+' '+c.unit:''}`,attrs=(r,i)=>`data-tip="${esc(tip(r))}" ${qualityAttrs(r,index,i)} ${c.filter?`data-drill-chart="${index}" data-drill-row="${i}" data-drill-metric="${c.key}" tabindex="0" role="button" aria-label="查看 ${esc(tip(r))}"`:''}`;
 const grid=Array.from({length:5},(_,i)=>{const v=min+span*i/4;return line?`<line x1="${left}" x2="${w-right}" y1="${y(v)}" y2="${y(v)}"/><text x="${left-10}" y="${y(v)+4}" text-anchor="end">${num(v,2)}</text>`:`<line x1="${x(v)}" x2="${x(v)}" y1="${top}" y2="${h-bottom}"/><text x="${x(v)}" y="${h-20}" text-anchor="middle">${num(v,2)}</text>`;}).join('');
 const pathFor=key=>{let pen=false;return rows.map((r,i)=>{if(r[key]==null){pen=false;return '';}if(r.gapBefore?.[key])pen=false;const part=`${pen?'L':'M'} ${px(i)} ${y(r[key])}`;pen=true;return part;}).join(' ');};
 const multiLines=c.seriesKeys?c.seriesKeys.map((key,i)=>`<path fill="none" stroke="${seriesColor(key,i)}" stroke-width="2.5" stroke-dasharray="${esc(c.seriesDash?.[key]||'')}" d="${pathFor(key)}"/>${rows.map((r,j)=>r[key]==null?'':`<circle cx="${px(j)}" cy="${y(r[key])}" r="4" fill="white" stroke="${seriesColor(key,i)}" stroke-width="2" ${trendHoverAttrs(c,index,j)} ${qualityAttrs(r,index,j)} data-tip="${esc(c.timeScale?date(r.capturedAt?.[key]||r.date):r.date)} · ${esc(seriesLabel(key))}：${num(r[key],c.integerTicks?0:2)} ${esc(c.unit)}"/>`).join('')}`).join(''):'';
 const lastDateIndex = rows.length - 1;
 const balanceTickCount = Math.min(rows.length, 7);
 const balanceDateTicks = c.key === 'netAllocated'
  ? new Set(Array.from({length: balanceTickCount}, (_, i) =>
    Math.round(i * lastDateIndex / Math.max(1, balanceTickCount - 1))))
  : null;
 const showDate = i => balanceDateTicks ? balanceDateTicks.has(i) : i%((c.monthly||c.timeScale)?Math.max(1,Math.ceil(rows.length/7)):state.range==='7d'?1:state.range==='30d'?2:Math.max(1,Math.ceil(rows.length/8)))===0||i===rows.length-1;
 const dateLabels=rows.map((r,i)=>showDate(i)?`<text x="${px(i)}" y="${h-24}" text-anchor="middle">${esc(c.timeScale?new Date(r.date).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):c.monthly?r.date.slice(0,7):String(r[c.label]).slice(5))}</text>`:'').join('');
 const barKeys=c.seriesKeys||[c.key,...(c.previousKey?[c.previousKey]:[])];
 const groupWidth=Math.min(56,plot/rows.length*.76),barWidth=groupWidth/barKeys.length;
 const timeBars=barMode?rows.map((r,i)=>barKeys.map((key,j)=>r[key]==null?'':`<rect class="time-series-bar" ${trendHoverAttrs(c,index,i)} ${qualityAttrs(r,index,i)} data-tip="${esc(c.key==='netAllocated'?tip(r):r.date)}" x="${px(i)-groupWidth/2+j*barWidth}" y="${Math.min(y(0),y(r[key]))}" width="${barWidth*.88}" height="${Math.abs(y(r[key])-y(0))}" rx="1" fill="${c.signedSeries?.includes(key)?(Number(r[key])<0?'#db4b45':'#38865a'):c.seriesKeys?seriesColor(key,j):c.signed?(Number(r[key])<0?'#db4b45':'#38865a'):j?'#a5b4a2':'#38865a'}"/>`).join('')).join(''):'';
 const dateColumns=line?rows.map((r,i)=>{
  const tooltipKeys=c.tooltipSeriesKeys||c.seriesKeys,tipLabel=key=>c.tooltipLabels?.[key]||seriesLabel(key),tipUnit=key=>c.tooltipUnits?.[key]||c.unit;
  const period=r.throughDate?`${r.date} 至 ${r.throughDate}`:r[c.label];
  const detail=c.seriesKeys?`${period}\n${tooltipKeys.map(key=>`${tipLabel(key)}：${num(r[key],['笔','人','个'].includes(tipUnit(key))?0:2)} ${tipUnit(key)}`).join('\n')}`:tip(r);
  return `<g class="registration-day" data-linked-date="${esc(r.date)}"><rect class="registration-hit" x="${c.timeScale?(i?(px(i-1)+px(i))/2:left):left+i*plot/rows.length}" y="${top}" width="${c.timeScale?(i===rows.length-1?w-right:(px(i)+px(i+1))/2)-(i?(px(i-1)+px(i))/2:left):plot/rows.length}" height="${h-bottom-top+28}" fill="transparent" ${trendHoverAttrs(c,index,i)} data-tip="${esc(detail)}" ${qualityAttrs(r,index,i)} ${c.seriesKeys?`data-tip-series="${esc(JSON.stringify(tooltipKeys.map((key,j)=>({label:tipLabel(key),value:num(r[key],['笔','人','个'].includes(tipUnit(key))?0:2)+' '+tipUnit(key)+(c.timeScale&&r.capturedAt?.[key]?' · '+date(r.capturedAt[key]):''),color:seriesColor(key,j)}))))}" data-tip-date="${esc(c.timeScale?date(r.date):r.throughDate?period:chartLabel(c,r))}"`:''} tabindex="0" ${c.filter?`role="button" data-drill-chart="${index}" data-drill-row="${i}" ${c.defaultDrillKey?`data-drill-metric="${c.defaultDrillKey}"`:''}`:''} aria-label="${esc(detail)}"/><line class="registration-guide" x1="${px(i)}" x2="${px(i)}" y1="${top}" y2="${h-bottom}" stroke="#8ea18e" stroke-dasharray="3 3" pointer-events="none"/></g>`;
 }).join(''):'';
 const qualityMarkers=rows.map((r,i)=>!r.dataQuality?.incomplete?'':`<g class="quality-marker" ${trendHoverAttrs(c,index,i)} ${qualityAttrs(r,index,i)} data-quality-open="true" data-tip="${esc(r.date)} · 数据不完整" tabindex="0" role="button" aria-label="${esc(r.date)} 数据不完整，待归属 ${r.dataQuality.pendingCount} 笔"><circle cx="${line?px(i):left-18}" cy="${line?top+8:top+i*(h-top-bottom)/rows.length+9}" r="7" fill="#fff3cd" stroke="#a06a00"/><text x="${line?px(i):left-18}" y="${line?top+12:top+i*(h-top-bottom)/rows.length+13}" text-anchor="middle" style="fill:#855800;font-size:12px;font-weight:bold">!</text></g>`).join('');
 const previousLine=line&&!barMode&&c.previousKey?`<polyline fill="none" stroke="#a5b4a2" stroke-width="2" stroke-dasharray="5 5" points="${rows.flatMap((r,i)=>r[c.previousKey]==null?[]:[`${px(i)},${y(r[c.previousKey])}`]).join(' ')}"/>`:'';
 const series=line?`<polyline fill="none" stroke="#38865a" stroke-width="2.5" points="${rows.flatMap((r,i)=>r[c.key]==null?[]:[`${px(i)},${y(r[c.key])}`]).join(' ')}"/>${rows.map((r,i)=>`${r[c.key]==null?'':`<circle cx="${px(i)}" cy="${y(r[c.key])}" r="4" fill="white" stroke="#38865a" stroke-width="2" ${attrs(r,i)}/>`}${i%Math.max(1,Math.ceil(rows.length/8))===0?`<text x="${px(i)}" y="${h-24}" text-anchor="middle">${esc(String(r[c.label]).slice(5))}</text>`:''}`).join('')}`:rows.map((r,i)=>{const v=Number(r[c.key]||0),y=top+i*(h-top-bottom)/rows.length;return `<text x="${left-8}" y="${y+15}" text-anchor="end">${esc(String(chartLabel(c,r)).split('/').at(-1).slice(0,24))}</text>${r[c.key]==null?`<text x="${x(0)+8}" y="${y+15}">—</text>`:''}<rect opacity="${r[c.key]==null?0:1}" x="${Math.min(x(0),x(v))}" y="${y}" width="${c.showValues?Math.abs(x(v)-x(0)):Math.max(1,Math.abs(x(v)-x(0)))}" height="19" rx="3" fill="${v<0?'#db4b45':'#428b61'}" ${attrs(r,i)}/>${c.showValues?`<text x="${x(v)+8}" y="${y+15}">${num(r[c.key])}</text><rect x="${left}" y="${y}" width="${plot}" height="24" fill="transparent" ${attrs(r,i)}/>`:''}`;}).join('');
 return `${c.seriesKeys?`<div class="ops-model-legend">${c.seriesKeys.map((key,i)=>`<span style="color:${seriesColor(key,i)}">${c.seriesDash?.[key]?'┄':'●'} ${esc(seriesLabel(key))}</span>`).join('')}</div>`:''}<div class="ops-chart"><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(c.title)}"><g class="ops-grid">${grid}</g><text x="${left}" y="14">${esc(c.axis||c.unit)}</text>${barMode&&c.signed?`<line x1="${left}" x2="${w-right}" y1="${y(0)}" y2="${y(0)}" stroke="#839588"/>`:''}${previousLine}${barMode?timeBars+dateLabels:c.seriesKeys?multiLines+dateLabels:series}<text x="${w/2}" y="${h-3}" text-anchor="middle">${line?(c.monthly?'月份（北京时间）':'日期（北京时间）'):esc(c.unit)}</text>${dateColumns}${qualityMarkers}</svg></div>${c.qualityNote?`<p class="chart-quality-note">${esc(c.qualityNote)}</p>`:''}`;
}
const usdtNumber = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 2});
const formatUsdtBalance = value => {
 if (value == null) return '—';
 if (/^-?0\.00\d+$/.test(value)) return value.startsWith('-') ? '−<0.01' : '<0.01';
 return usdtNumber.format(value);
};
const format=(v,type)=>v==null?'—':type==='literal-text'?v:type==='usdt-balance'?formatUsdtBalance(v):type==='market'?marketName(v):type==='creation-mode'?creationModeLabel(v):type==='date'?date(v):type==='money'?num(v,2):type==='number'?num(v):typeof v==='boolean'?(v?'是':'否'):Array.isArray(v)?v.map(attributionLabel).join('、'):String(attributionLabel(v));
let singleEventChart=null;
function eventUnknownNotice(){const q=data.unassignedEventQuality;return q?`<div class="note">无法确定所属赛事：待归属 ${q.pendingCount} 笔，未分配到任何比赛。<button class="phase-quality-badge" data-quality-open="true" data-quality-event-unknown="true">查看对应流水 ↗</button></div>`:'';}
function eventQualityBadge(row){const q=row.dataQuality;return q?.incomplete?`<button class="phase-quality-badge" data-quality-open="true" data-event-quality="${data.items.indexOf(row)}" data-tip="数据不完整" ${q.destination?'':'disabled'}>! 数据不完整 · 待归属 ${q.pendingCount} 笔${q.destination?' ↗':''}</button>`:'';}
function tooltipQuality(t){if(t.dataset.qualityEventUnknown)return data.unassignedEventQuality;if(t.dataset.eventQuality!==undefined)return data.items[Number(t.dataset.eventQuality)]?.dataQuality;const index=Number(t.dataset.qualityChart),c=index===-1?singleEventChart:data.charts[index];return t.dataset.qualityUnknown?c?.unassignedQuality:c?.rows[Number(t.dataset.qualityRow)]?.dataQuality;}
function singleEventPanel(){if(state.view!=='event-analysis')return '';if(!data.items.length)return `<section class="panel"><h2>单场分析</h2>${eventUnknownNotice()}<div class="empty">当前筛选下暂无赛事数据</div></section>`;const selected=data.items[0];return `<section class="panel"><h2>单场分析</h2>${eventUnknownNotice()}<p>列表遵循整页市场筛选与当前分页</p><div class="ops-single"><div class="ops-event-list">${data.items.map((row,i)=>`<button class="button" data-select-event="${i}">${esc(row.fixtureName||row.eventId)}${row.dataQuality?.incomplete?` <small>⚠ 数据不完整 · 待归属 ${row.dataQuality.pendingCount} 笔</small>`:''}<small class="event-kickoff">${row.kickoffAt?esc(date(row.kickoffAt))+'（北京时间）':'比赛时间未记录'}</small> <span class="${Number(row.realizedPnl)<0?'down':'up'}">${num(row.realizedPnl,2)}</span></button>`).join('')}</div><div id="single-event-analysis">${singleEventBody(selected)}</div></div>${detailPager()}</section>`;}
function t30Select(key,label,choices,selected=[]){
 const checked=choices.filter(([value])=>selected.includes(value));
 const summary=checked.length?checked.map(([,name])=>name).join('、'):'全部';
 return `<div class="ops-filter-field"><span>${label}</span><details class="ops-select" data-filter-key="${key}"><summary aria-label="${label}"><span data-filter-value>${esc(summary)}</span><i aria-hidden="true"></i></summary><div class="ops-select-menu">${choices.map(([v,title])=>`<label><input type="checkbox" name="${key}" value="${esc(v)}" ${selected.includes(v)?'checked':''}><span>${esc(title)}</span></label>`).join('')||'暂无可选数据'}</div></details></div>`;
}
function t30Events(markets,selected){
 const choices=data.events.filter(e=>!markets.length||markets.includes(e.market)).map(e=>[e.eventId,e.fixture]);
 return t30Select('event','赛事',choices,selected);
}
function t30Filters(){
 $('#filters').innerHTML=t30Select('market','市场',data.markets.map(m=>[m,data.marketLabels[m]]),state.filters.market)+
  t30Events(state.filters.market||[],state.filters.event)+t30Select('model','模型',data.models.map(m=>[m,m]),state.filters.model)+
  '<button type="submit" class="button filter-apply">应用筛选</button><button type="button" class="button" data-clear>清空筛选</button>';
 $('#scope').style.display='none';
}
document.addEventListener('change',e=>{
 if(state.view!=='t30-review'||e.target.name!=='market')return;
 const form=$('#filters'),values=new FormData(form);
 form.querySelector('[data-filter-key="event"]').parentElement.outerHTML=t30Events(values.getAll('market'),values.getAll('event'));
});
function t30Page(){
 const p=params();p.set('download','xlsx');
 return `<section class="panel"><h2>赛前 T-30 明细 · ${data.total} 条</h2><div class="table-wrap"><table><thead><tr>${data.columns.map(c=>`<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${data.items.map(row=>`<tr>${row.map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${data.columns.length}">当前筛选下暂无记录</td></tr>`}</tbody></table></div><div class="pager"><span>第 ${data.page} / ${Math.max(1,Math.ceil(data.total/20))} 页 · 每页 20 条</span><div><button data-page="${data.page-1}" ${data.page<=1?'disabled':''}>上一页</button><button data-page="${data.page+1}" ${data.page*20>=data.total?'disabled':''}>下一页</button> <a class="button" href="/api/operations?${esc(p.toString())}" download>导出 Excel</a></div></div></section>`;
}
function singleEventBody(row){const models=row.models||[],c={title:'LLM 表现对比',type:'bars',rows:models,key:'realizedPnl',label:'modelId',unit:'USDT',filter:null};
 singleEventChart=c;
 const palette=['#397bf1','#8959e9','#18b1a2','#f78b26','#e44396','#08a75c','#11a6c2','#8495ac'];
 const color=id=>{const known=[['deepseek',0],['gemini',1],['glm',2],['claude',3],['qwen',4],['gpt',5],['grok',6],['mimo',7]].find(([name])=>String(id).toLowerCase().includes(name));return palette[known?.[1]??0];};
 const money=value=>value==null?'—':Number(value).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
 return `<h2>${esc(row.fixtureName||row.eventId)}</h2>${eventQualityBadge(row)}${row.unassignedModelPendingCount?`<p class="chart-quality-note">其中 ${row.unassignedModelPendingCount} 笔无法确定模型，未分配到模型。</p>`:''}<p>比赛时间：${row.kickoffAt?esc(date(row.kickoffAt))+'（北京时间）':'未记录'}</p><p>已实现盈亏分量 ${num(row.realizedPnl,2)} USDT</p>${chart(c,-1)}<div class="ops-event-models event-model-cards">${models.map(m=>`<section class="event-model-card"><h3 style="color:${color(m.modelId)}">${esc(String(m.modelId).split('/').at(-1))}</h3>${businessQualityBadge(m.dataQuality,-1,models.indexOf(m))}<p class="event-model-direction">方向：${esc(m.direction||'未记录')}</p><div class="event-model-pnl ${m.realizedPnl==null?'flat':Number(m.realizedPnl)<0?'down':'up'}" aria-label="已实现盈亏">${Number(m.realizedPnl)>0?'+':''}${money(m.realizedPnl)} <small>USDT</small></div><dl><div><dt>买入</dt><dd>${money(m.buyValue)} USDT</dd></div><div><dt>回款</dt><dd>${money(m.returnValue)} USDT</dd></div></dl></section>`).join('')}</div>`;}

function overviewUserTable(){
 const agent=state.view==='agents';
 const cell=(r,c,i)=>c.key==='displayName'?`<button class="overview-user-link" data-record="${i}">${esc(r[c.key])}</button>`:c.key==='stage'?`<span class="overview-stage">${esc(r.stage)}</span>`:c.type==='date'?`<span title="${esc(date(r[c.key]))}">${r[c.key]?esc(new Date(r[c.key]).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai'})):'—'}</span>`:esc(format(r[c.key],c.type));
 return `<section class="panel ops-table overview-user-table"><div class="panel-head"><div><h2>${agent?'Agent 运营明细':'用户运营明细'}</h2></div><button class="button" data-sort="volume">成交额 ${data.sort==='volume'&&data.direction==='asc'?'↑':'↓'}</button></div><p class="overview-user-count">匹配 ${num(data.total)} ${agent?'个 Agent':'位用户'} · 最近活跃按最近真实成交统计 · 阶段为当前状态</p><div class="table-wrap"><table><thead><tr>${data.columns.map(c=>`<th>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${data.items.map((r,i)=>`<tr>${data.columns.map(c=>`<td>${cell(r,c,i)}</td>`).join('')}</tr>`).join('')}</tbody></table>${data.items.length?'':'<div class="empty">没有匹配记录，请清空筛选或调整时间</div>'}</div><div class="pager"><span>第 ${data.page} 页 / ${Math.max(1,Math.ceil(data.total/data.pageSize))} 页</span><div><button class="button" data-export>导出 CSV</button><button data-page="${data.page-1}" ${data.page<=1?'disabled':''}>上一页</button><button data-page="${data.page+1}" ${data.page*data.pageSize>=data.total?'disabled':''}>下一页</button></div></div></section>`;
}
function table() {
 if (state.view === 'agents') return overviewUserTable();
 if (state.view === 'order-list') return orderDetailsTable();

 const view = state.view;
 let title = names[view].endsWith('明细') ? names[view] : names[view] + '明细';
 if (state.filters.attribution?.includes('PENDING')) {
  title = view === 'platform-pnl-details' ? '平台模型待归属流水明细' : '用户待归属流水明细';
 } else if (view === 'failures') {
  title = '失败异常明细';
 }
 const emptyMessage = view === 'user-balances' ? '没有匹配的绑定记录' : '没有匹配记录，请清空筛选或调整时间';
 const headers = data.columns.map(column => {
  if (column.sortable === false) return `<th>${esc(column.label)}</th>`;
  const arrow = data.sort === column.key ? (data.direction === 'asc' ? '↑' : '↓') : '↕';
  return `<th><button data-sort="${esc(column.key)}">${esc(column.label)} ${arrow}</button></th>`;
 }).join('');
 const rows = data.items.map((row, index) => {
  const cells = data.columns.map(column => {
   if (column.key === 'pendingCount' && row.pendingDestination) {
    return `<td><button class="summary-link" data-pending-row="${index}">${num(row.pendingCount)} 笔 ↗</button></td>`;
   }
   return `<td>${esc(format(row[column.key], column.type))}</td>`;
  }).join('');
  return `<tr>${cells}<td><button class="detail-btn" data-record="${index}">查看详情 ↗</button></td></tr>`;
 }).join('');
 const pageCount = Math.max(1, Math.ceil(data.total / data.pageSize));

 return `<section class="panel ops-table${view === 'user-details' ? ' user-details-table' : ''}">
  <div class="panel-head"><h2>${esc(title)} · ${num(data.total)} 条</h2><button class="button" data-export>导出筛选结果 CSV</button></div>
  <div class="table-wrap"><table><thead><tr>${headers}<th>关联详情</th></tr></thead><tbody>${rows}</tbody></table>
   ${rows ? '' : `<div class="empty">${emptyMessage}</div>`}
  </div>
  <div class="pager"><span>第 ${data.page} 页 / ${pageCount} 页 · 全量排序</span><div>
   <button data-page="${data.page - 1}" ${data.page <= 1 ? 'disabled' : ''}>上一页</button>
   <button data-page="${data.page + 1}" ${data.page * data.pageSize >= data.total ? 'disabled' : ''}>下一页</button>
  </div></div>
 </section>`;
}

const chartModeKey=c=>state.view+':chart:'+c.title+':'+c.key;
function modelComparisonPanel(c,index){
 const palette=['#397bf1','#8959e9','#10b99a','#f5a245','#e85a9d','#11b877','#16b7ce','#8b9bb0'];
 const modelIds=[...new Set(c.rows.map(r=>r.modelId))].sort(),color=r=>palette[modelIds.indexOf(r.modelId)%palette.length];
 const short=r=>String(r.modelId).split('/').at(-1),brand=r=>{const id=short(r).toLowerCase();return [['deepseek','DeepSeek'],['gemini','Gemini'],['claude','Claude'],['gpt','GPT'],['grok','Grok'],['qwen','Qwen'],['glm','GLM'],['mimo','MiMo']].find(([key])=>id.includes(key))?.[1]||short(r).slice(0,12);};
 const money=v=>num(v,2),signed=v=>v==null?'—':`${Number(v)>0?'+':''}${money(v)}`;
 const entries=c.rows.map((r,i)=>({r,i,v:r[c.key]==null?null:Number(r[c.key])})).sort((a,b)=>(b.v??-Infinity)-(a.v??-Infinity));
 const known=entries.filter(e=>e.v!==null),total=known.reduce((n,e)=>n+e.v,0),missing=known.length!==entries.length;
 const tip=e=>`${e.r.modelId}\n本期下单：${num(e.r.orders)} 笔\n实际成交金额：${money(e.r.volume)} USDT${c.key==='volume'&&total>0?`\n成交金额占比：${num(e.v/total*100,2)}%`:''}\n累计已实现盈亏：${signed(e.r.realizedPnl)} USDT\n覆盖范围：${e.r.coverage||'—'}`;
 const attrs=e=>`data-drill-chart="${index}" data-drill-row="${e.i}" ${qualityAttrs(e.r,index,e.i)} data-tip="${esc(tip(e))}" tabindex="0" role="button" aria-label="${esc(tip(e))}"`;
 const legend=()=>`<div class="model-viz-legend">${entries.map(e=>`<button ${attrs(e)}><i style="background:${color(e.r)}"></i><span>${esc(short(e.r))}</span><b>${num(e.v,c.key==='orders'?0:2)}</b></button>${businessQualityBadge(e.r.dataQuality,index,e.i)}`).join('')}</div>`;
 let graphic='',title='',description='';
 if(c.key==='orders'){
  title='下单活跃度';description='弧长表示下单数，以最多下单模型为基准';
  const maximum=Math.max(0,...known.map(e=>e.v)),gap=Math.min(15,113/Math.max(1,entries.length)),stroke=Math.min(11,gap*.7);
  const point=(radius,angle)=>[180+radius*Math.cos(angle),175+radius*Math.sin(angle)];
  const arc=(radius,fraction)=>{const start=-Math.PI*.75,end=start+Math.PI*1.5*fraction,a=point(radius,start),b=point(radius,end);return `M ${a.join(' ')} A ${radius} ${radius} 0 ${fraction>2/3?1:0} 1 ${b.join(' ')}`;};
  graphic=`<svg class="model-radial" viewBox="0 0 360 330" role="img" aria-label="模型下单活跃度径向柱状图">${entries.map((e,j)=>{const radius=152-j*gap;return `<g ${attrs(e)}><path d="${arc(radius,1)}" fill="none" stroke="#eaf0eb" stroke-width="${stroke}" stroke-linecap="round"/>${e.v>0&&maximum?`<path d="${arc(radius,e.v/maximum)}" fill="none" stroke="${color(e.r)}" stroke-width="${stroke}" stroke-linecap="round"/>`:''}</g>`;}).join('')}<text x="180" y="174" text-anchor="middle" class="radial-max">${num(maximum)}</text><text x="180" y="198" text-anchor="middle" class="radial-caption">最多下单笔数</text></svg>${legend()}`;
 }else if(c.key==='volume'){
  title='成交金额分布';description='矩形面积表示模型成交金额占比';
  const tiles=[];
  const partition=(items,x,y,w,h)=>{if(!items.length)return;if(items.length===1){tiles.push({...items[0],x,y,w,h});return;}const sum=items.reduce((n,e)=>n+e.v,0);let acc=0,cut=1,best=Infinity;for(let i=1;i<items.length;i++){acc+=items[i-1].v;const distance=Math.abs(acc-sum/2);if(distance<best){best=distance;cut=i;}}const first=items.slice(0,cut),ratio=first.reduce((n,e)=>n+e.v,0)/sum;if(w>=h){partition(first,x,y,w*ratio,h);partition(items.slice(cut),x+w*ratio,y,w*(1-ratio),h);}else{partition(first,x,y,w,h*ratio);partition(items.slice(cut),x,y+h*ratio,w,h*(1-ratio));}};
  partition(entries.filter(e=>e.v>0),4,4,352,392);
  graphic=tiles.length?`<svg class="model-treemap" viewBox="0 0 360 400" role="img" aria-label="模型成交金额矩形树图">${tiles.map(e=>`<g ${attrs(e)}><rect x="${e.x+1}" y="${e.y+1}" width="${Math.max(0,e.w-2)}" height="${Math.max(0,e.h-2)}" rx="5" fill="${color(e.r)}" fill-opacity=".14" stroke="${color(e.r)}"/><svg x="${e.x+4}" y="${e.y+4}" width="${Math.max(0,e.w-8)}" height="${Math.max(0,e.h-8)}" overflow="hidden">${e.w>55&&e.h>50?`<text x="50%" y="${e.h/2-12}" text-anchor="middle" class="treemap-name">${esc(brand(e.r))}</text><text x="50%" y="${e.h/2+10}" text-anchor="middle" fill="${color(e.r)}" class="treemap-value">${money(e.v)}</text>`:''}</svg></g>`).join('')}</svg>${legend()}`:`<div class="empty model-viz-empty">暂无成交金额</div>${legend()}`;
 }else{
  title='累计已实现盈亏';description='以 0 为基线，绿色盈利、红色亏损';
  const bound=Math.max(1,...known.map(e=>Math.abs(e.v))),x=v=>214+v/bound*89,h=Math.max(400,entries.length*43+74),step=(h-84)/Math.max(1,entries.length);
  graphic=`<svg class="model-lollipop" viewBox="0 0 360 ${h}" role="img" aria-label="模型累计已实现盈亏发散棒棒糖图"><line x1="214" x2="214" y1="28" y2="${h-44}" stroke="#91a59a" stroke-dasharray="4 5"/><text x="214" y="18" text-anchor="middle" class="radial-caption">0</text>${entries.map((e,i)=>{const y=48+i*step,fill=e.v<0?'#e05259':e.v>0?'#12a473':'#91a59a';return `<g ${attrs(e)}><rect x="0" y="${y-18}" width="360" height="${step}" fill="transparent"/><text x="4" y="${y+4}" class="lollipop-name">${esc(brand(e.r))}${e.r.dataQuality?.incomplete?' ⚠':''}</text>${e.v===null?`<text x="214" y="${y+4}" text-anchor="middle" class="radial-caption">—</text>`:`<line x1="214" x2="${x(e.v)}" y1="${y}" y2="${y}" stroke="${fill}" stroke-width="5" stroke-linecap="round"/><circle cx="${x(e.v)}" cy="${y}" r="5.5" fill="${fill}" stroke="white" stroke-width="2"/><text x="${x(e.v)+(e.v<0?-9:9)}" y="${y+4}" text-anchor="${e.v<0?'end':'start'}" fill="${fill}" class="lollipop-value">${signed(e.v)}</text>`}</g>`;}).join('')}<text x="126" y="${h-18}" text-anchor="middle" class="radial-caption">亏损 ←</text><text x="302" y="${h-18}" text-anchor="middle" class="radial-caption">→ 盈利</text></svg>${legend()}`;
 }
 return `<section class="panel model-comparison model-viz-panel"><h2>${title}</h2><p>${description}</p><div class="model-viz-total ${c.signed?(total<0?'down':'up'):''}">${known.length?c.signed?signed(total):num(total,c.unit==='USDT'?2:0):'—'} <small>${c.key==='orders'?'笔订单':'USDT'}${missing?' · 已知部分':''}</small></div><div class="model-viz-graphic">${graphic}</div><p class="model-viz-note">${esc(c.note)} · 悬浮查看数值，点击查看明细</p></section>`;
}
function strategyAnalysisPanel(c,index){
 const comparison=(title,key,unit)=>`<div><h3>${title}</h3>${chart({...c,type:'bars',title,rows:c.rows,key,label:'name',labelType:'strategy',unit,filter:'strategy',showValues:true},index)}</div>`;
 return `<section class="panel strategy-analysis"><h2>策略分析</h2><p>下单按创建日期统计，成交按实际发生日期统计。点击策略查看平台模型订单。</p><div class="strategy-analysis-charts">${comparison('各策略下单数','orders','笔')}${comparison('各策略实际成交额','volume','USDT')}</div></section>`;
}
function phaseChange(a,b,col){
 if(a==null||b==null||!Number.isFinite(Number(a))||!Number.isFinite(Number(b)))return '无法比较';
 a=Number(a);b=Number(b);const delta=b-a,unit=col.unit||'',signed=col.signed||/pnl/i.test(col.key),amount=`${delta>0?'+':''}${num(delta,2)} ${unit}`;
 if(col.percentageComparison){
  if(delta===0)return '0.00%（持平）';
  if(a===0)return `${col.periodComparison?'上期':'前段'}为 0，无法计算百分比`;
  const percent=delta/Math.abs(a)*100;return `${percent>0?'+':''}${num(percent,2)}%`;
 }
 if(delta===0)return '持平';
 if(unit==='%')return `${delta>0?'↑':'↓'} ${num(Math.abs(delta),2)} 个百分点`;
 if(signed&&(a<=0||b<=0))return `${a<0&&b>0?'转盈':a>0&&b<0?'转亏':a<0&&b===0?'亏损归零':a>0&&b===0?'盈利归零':a===0?'由零变化':delta>0?'亏损收窄':'亏损扩大'} · ${amount}`;
 if(a===0)return `由 0 增至 ${num(b,2)} ${unit}`;
 return `${delta>0?'↑':'↓'} ${num(Math.abs(delta/a)*100,1)}%${signed?' · '+amount:''}`;
}
function phaseBarColor(col,value,period){
 return col.signed||/pnl/i.test(col.key)?(Number(value)<0?(period?'#d84545':'#efaaaa'):(period?'#25854f':'#9dceb0')):(period?'#2e7956':'#a3b99b');
}
function phaseRelatedColumns(c,col){
 const base=key=>key==='avgPnl'?'realizedPnl':key.replace(/^avg([A-Z])/,(_,letter)=>letter.toLowerCase());
 return (c.tooltipColumns||c.columns).filter(item=>base(item.key)===base(col.key)).sort((a,b)=>Number(a.unit.endsWith('/日'))-Number(b.unit.endsWith('/日')));
}
function phaseQuality(row,key){return row.qualityByKey?.[key];}
function phaseQualityText(row,key){const q=phaseQuality(row,key);return q?`${q.incomplete?'数据不完整':'已收录数据完整'} · 待归属 ${q.pendingCount} 笔（段内 ${q.periodPendingCount} 笔、段前 ${q.historicalPendingCount} 笔）${q.issues?.length?' · '+q.issues.join('、'):''}`:'';}
function phaseComparisonChange(c,col){return c.rows.some(row=>phaseQuality(row,col.key)?.incomplete)?'数据不完整 · 暂不判断涨跌':phaseChange(c.rows[0].values[col.key],c.rows[1].values[col.key],{...col,percentageComparison:!!(c.userComparison||c.periodComparison),periodComparison:!!c.periodComparison});}
function phaseTooltip(c,col){
 return phaseRelatedColumns(c,col).map(item=>{
 const digits=item.digits??(['USDT','%'].includes(item.unit)?2:0);
 const values=c.rows.map(row=>{const v=row.values[item.key];return `${row.name}（${row.description}）：${v==null||!Number.isFinite(Number(v))?'—':num(v,digits)+' '+item.unit} ${phaseQualityText(row,item.key)}`;});
 return `${item.label}\n${values.join('\n')}\n前后段变化：${phaseComparisonChange(c,item)}`;
 }).join('\n\n');
}
function phaseComparison(c,index){
 if(c.rows.length!==2)return `<section class="panel phase-comparison ${c.userComparison?'user-period-comparison':''}"><h2>${esc(c.title)}</h2><p>${esc(c.note)}</p><div class="empty">暂无可用的对比周期</div></section>`;
 const orderPair=state.view==='orders'&&c.periodComparison;
 const groups=Map.groupBy(c.columns,col=>orderPair&&['%','USDT'].includes(col.unit)?'rate-amount':(col.unit||'').replace('/日',''));
 return `<section class="panel phase-comparison ${c.userComparison?'user-period-comparison':''}"><h2>${esc(c.title)}</h2><p>${esc(c.note)}</p><div class="phase-periods">${c.rows.map((r,i)=>`<span><i class="phase-swatch phase-${i}"></i>${esc(r.name)}：${esc(r.description)}${r.dataQuality?.incomplete?` <button class="phase-quality-badge" data-quality-open="true" data-quality-chart="${index}" data-quality-row="${i}" ${r.dataQuality.destination?'':'disabled'}>! 数据不完整 · 待归属 ${r.dataQuality.pendingCount} 笔${r.dataQuality.destination?' ↗':''}</button>`:''}</span>`).join('')}</div><div class="phase-unit-grid${orderPair?' order-period-grid':''}">${[...groups.values()].map(cols=>{
 const hasPnl=cols.some(col=>col.signed||/pnl/i.test(col.key)),baseUnit=(cols[0].unit||'').replace('/日',''),mixed=orderPair&&cols.some(col=>col.unit==='%')&&cols.some(col=>col.unit==='USDT'),dual=mixed||cols.some(col=>col.unit.endsWith('/日'))&&cols.some(col=>!col.unit.endsWith('/日'));
 const axisFor=col=>mixed?(col.unit==='USDT'?1:0):dual&&col.unit.endsWith('/日')?1:0,axisUnits=mixed?['%','USDT']:dual?[baseUnit,baseUnit+'/日']:[cols[0].unit];
 const axes=axisUnits.map((unit,i)=>{const values=cols.filter(col=>axisFor(col)===i).flatMap(col=>c.rows.map(r=>r.values[col.key])).filter(v=>v!=null&&Number.isFinite(Number(v))).map(Number),low=Math.min(0,...values),high=Math.max(0,...values),rough=Math.max(Math.abs(low),high,1)/4,magnitude=10**Math.floor(Math.log10(rough)),step=Math.ceil(rough/magnitude)*magnitude;return {unit,step,negative:Math.ceil(-low/step),positive:Math.ceil(high/step)};});
 const negative=Math.max(...axes.map(a=>a.negative)),positive=Math.max(1,...axes.map(a=>a.positive)),count=negative+positive,zero=positive/count*100;
 const y=(v,axis=0)=>(positive-v/axes[axis].step)/count*100;
 const ticks=Array.from({length:count+1},(_,i)=>positive-i);

 return `<div class="phase-unit-group${dual?' phase-dual-axis':''}${cols.length>4?' phase-wide':''}"><h3>${mixed?'失败率与实际成交金额对比':(c.periodComparison?(dual?'周期总量与日均对比':'本期与上期对比'):dual?'阶段总量与日均对比':'阶段指标')+' · '+esc(baseUnit)}</h3><p class="phase-hint">${mixed?'失败率与金额使用不同刻度，请按轴读取数值。':dual?'总量与日均使用不同刻度，请按轴读取数值。':''}${hasPnl?(c.periodComparison?'盈亏：正绿负红；上期浅色、本期深色。':'盈亏：正值绿色、负值红色；前段浅色、后段深色。'):c.periodComparison?'上期浅色、本期深色；点击柱子查看明细。':'前段浅色、后段深色；点击柱子查看明细。'}</p><div class="phase-group-scroll"><div class="phase-group-canvas" style="--phase-count:${cols.length};min-width:${Math.max(280,cols.length*(c.userComparison||state.view==='agents'?80:112)+(dual?110:60))}px"><div class="phase-axis-titles"><span>${mixed?'左轴：失败率':dual?'左轴：阶段总量':'数值'}（${esc(axisUnits[0])}）</span>${dual?`<span>右轴：${mixed?'成交金额':'日均'}（${esc(axisUnits[1])}）</span>`:''}</div><div class="phase-plot">${ticks.map(v=>`<div class="phase-tick${v===0?' phase-zero':''}" style="top:${(positive-v)/count*100}%"><span>${num(v*axes[0].step,2)}</span>${dual?`<span class="phase-right-tick">${num(v*axes[1].step,2)}</span>`:''}</div>`).join('')}${cols.map((col,n)=>{const k=c.columns.indexOf(col),a=c.rows[0].values[col.key],b=c.rows[1].values[col.key],axis=axisFor(col);return `<div class="phase-category" data-tip="${esc(phaseTooltip(c,col))}" data-phase-chart="${index}" data-phase-column="${c.columns.indexOf(col)}" tabindex="0" aria-label="${esc(phaseTooltip(c,col))}" style="left:${n/cols.length*100}%;width:${100/cols.length}%">${c.rows.map((row,j)=>{const value=row.values[col.key];if(value==null||!Number.isFinite(Number(value)))return `<span class="phase-missing" style="left:${j?65:25}%">—</span>`;const v=Number(value),target=row.links?.[col.key],tip=`${row.name}：${row.description}\n${col.label}：${num(v,col.digits??(['USDT','%'].includes(col.unit)?2:0))} ${col.unit}\n前后段变化：${phaseComparisonChange(c,col)}\n${c.note}`,color=phaseBarColor(col,v,j);return `<${target?'button':'div'} class="phase-bar" style="left:${j?56:16}%;top:${Math.min(y(v,axis),zero)}%;height:${Math.abs(y(v,axis)-zero)}%;--bar-color:${color}" ${target?`data-insight-link="${index}" data-insight-row="${j}" data-insight-column="${k}" aria-label="${esc(tip)}，查看明细"`:''}><span class="phase-bar-value ${v<0?'negative':''}">${num(v,col.digits??(['USDT','%'].includes(col.unit)?2:0))}${phaseQuality(row,col.key)?.incomplete?' ⚠':''}</span></${target?'button':'div'}>`;}).join('')}</div>`;}).join('')}</div><div class="phase-category-labels">${cols.map(col=>`<div data-tip="${esc(phaseTooltip(c,col))}" data-phase-chart="${index}" data-phase-column="${c.columns.indexOf(col)}"><h4>${esc(col.label)}<small>${dual?axisFor(col)===1?'右轴 · ':'左轴 · ':''}${esc(col.unit)}</small></h4></div>`).join('')}</div></div></div></div>`;
 }).join('')}</div></section>`;
}

const participationUnits={};
function participationPanel(c,index){
 const isUser=!!c.userParticipation,denominator=isUser?'users':'agents',entity=isUser?'用户':'现存 Agent',countUnit=isUser?'人':'个',palette=['#2e7956','#91a985','#6689b0'],barWidth=Math.min(28,72/c.rows.length),barLeft=j=>10+j*80/c.rows.length,groups=Map.groupBy(c.columns,col=>col.unit);
 const selected=participationUnits[state.view+':'+c.title]||(isUser?'%':'个');
 const visibleGroups=[...groups.entries()].filter(([unit])=>unit===selected);
 return `<section class="panel phase-comparison ${isUser?'user-participation':'agent-participation'}"><h2>${esc(c.title)}</h2><p>${esc(c.note)}</p>${`<div class="participation-switch" role="group" aria-label="${isUser?'用户':'Agent'}交易参与指标">${[...groups.keys()].map(unit=>`<button type="button" class="button ${selected===unit?'active':''}" data-participation-chart="${index}" data-participation-unit="${esc(unit)}" aria-pressed="${selected===unit}">${({人:'人数',个:'Agent 数量',笔:'订单数',USDT:'成交金额','%':'参与率'})[unit]}</button>`).join('')}</div>`}<div class="phase-periods">${c.rows.map((row,j)=>`<span><i class="phase-swatch" style="background:${palette[j]}"></i>${esc(row.name)}</span>`).join('')}</div><div class="phase-unit-grid">${visibleGroups.map(([unit,cols])=>{
 const max=Math.max(1,...cols.flatMap(col=>c.rows.map(row=>Number(row.values[col.key])||0))),step=unit==='%'?25:Math.max(['人','个','笔'].includes(unit)?1:.01,10**Math.floor(Math.log10(max/4))*Math.ceil(max/4/10**Math.floor(Math.log10(max/4)))),top=unit==='%'?100:Math.ceil(max/step)*step;
 const tip=col=>c.rows.map((row,j)=>{if(isUser){const v=row.values;return {label:row.name,value:v.users==null?'数据不可用':`${num(v.users)} 人；下单 ${num(v.ordered)} 人（${v.orderRate==null?'—':num(v.orderRate,2)+'%'}）；成交 ${num(v.traded)} 人（${v.tradeRate==null?'—':num(v.tradeRate,2)+'%'}）`,color:palette[j]};}const v=row.values[col.key],rate=col.key==='orderRate'||col.key==='tradeRate',key=col.key==='orderRate'?'ordered':'traded';return {label:row.name,value:v==null?(row.values[denominator]==null?'—（数据不可用）':`—（本组无${entity}）`):num(v,['USDT','%'].includes(unit)?2:0)+' '+unit+(rate?`（${num(row.values[key])} / ${num(row.values[denominator])} ${countUnit}）`:''),color:palette[j]};});
 const attrs=col=>`data-tip="${esc(col.label)}" data-tip-date="${esc(col.label+'（'+unit+'）')}" data-tip-series="${esc(JSON.stringify(tip(col)))}"`;
 return `<div class="phase-unit-group"><h3>${esc(({人:'注册人群人数对比',个:'Agent 数量对比',笔:'创建订单数',USDT:'实际成交金额','%':'交易参与率'})[unit])}</h3><p class="phase-hint">${unit==='%'?`分母为各组${entity}数；点击查看参与${isUser?'用户':' Agent'}明细。`:'悬浮对比各组数值，点击柱子查看明细。'}</p><div class="phase-group-scroll"><div class="phase-group-canvas" style="--phase-count:${cols.length};min-width:${Math.max(280,cols.length*112+60)}px"><div class="phase-axis-titles"><span>${esc(unit)}</span></div><div class="phase-plot">${Array.from({length:Math.round(top/step)+1},(_,i)=>i*step).map(v=>`<div class="phase-tick${v===0?' phase-zero':''}" style="top:${100-v/top*100}%"><span>${num(v,2)}</span></div>`).join('')}${cols.map((col,n)=>`<div class="phase-category" ${attrs(col)} tabindex="0" style="left:${n/cols.length*100}%;width:${100/cols.length}%">${c.rows.map((row,j)=>{const value=row.values[col.key],k=c.columns.indexOf(col);if(value==null)return `<span class="phase-missing" style="left:${barLeft(j)+barWidth/2}%">—</span>`;return `<button class="phase-bar" style="left:${barLeft(j)}%;width:${barWidth}%;top:${100-Number(value)/top*100}%;height:${Number(value)/top*100}%;--bar-color:${palette[j]}" data-insight-link="${index}" data-insight-row="${j}" data-insight-column="${k}" aria-label="${esc(row.name+' '+col.label+' '+num(value,2)+' '+unit+'，查看明细')}"><span class="phase-bar-value">${num(value,['USDT','%'].includes(unit)?2:0)}</span></button>`;}).join('')}</div>`).join('')}</div><div class="phase-category-labels">${cols.map(col=>`<div ${attrs(col)}><h4>${esc(col.label)}<small>${esc(unit)}</small></h4></div>`).join('')}</div></div></div></div>`;
 }).join('')}</div></section>`;
}
const businessSortModes={};
function businessSortKey(c){return state.view+':'+c.title;}
function businessSortStorageKey(){return 'arena-business-sort:v1:'+state.view;}
function businessSortSelection(c){
 const fallback=c.columns.some(col=>col.key==='realizedPnl')?'realizedPnl:desc':'pnl:desc',key=businessSortKey(c);
 let saved=businessSortModes[key];
 if(saved===undefined){try{saved=localStorage.getItem(businessSortStorageKey());}catch{}}
 const [metric,direction]=String(saved||'').split(':');
 const valid=(saved==='name:asc')||(['orders','filled','volume','realizedPnl','pnl'].includes(metric)&&c.columns.some(col=>col.key===metric)&&['asc','desc'].includes(direction));
 return businessSortModes[key]=valid?saved:fallback;
}
function saveBusinessSort(c,value){
 businessSortModes[businessSortKey(c)]=value;
 try{localStorage.setItem(businessSortStorageKey(),value);}catch{}
}

function orderedBusinessRows(c,sort,label){
 const [key,direction]=sort.split(':');
 return c.rows.map((row,r)=>({row,r})).sort((a,b)=>{
  if(key!=='name'){
   const av=a.row.values[key],bv=b.row.values[key],ak=av!=null&&Number.isFinite(Number(av)),bk=bv!=null&&Number.isFinite(Number(bv));
   if(ak!==bk)return ak?-1:1;
   if(ak&&Number(av)!==Number(bv))return (Number(av)-Number(bv))*(direction==='asc'?1:-1);
  }
  return label(a.row).localeCompare(label(b.row),'zh-CN',{numeric:true})||a.r-b.r;
 });
}
function businessQualityBadge(q,index,row){return q?.incomplete?`<button class="phase-quality-badge" data-quality-open="true" data-quality-chart="${index}" ${row===null?'data-quality-unknown="true"':`data-quality-row="${row}"`} ${q.destination?'':'disabled'}>! 数据不完整 · 待归属 ${q.pendingCount} 笔${q.destination?' ↗':''}</button>`:'';}
function businessComparisonPanel(c,index){
 const isPnl=col=>col.signed||/pnl/i.test(col.key),groups=Map.groupBy(c.columns,col=>col.unit+'|'+(isPnl(col)?'pnl':'normal')),label=row=>c.labelType==='market'?marketName(row.name):row.name,palette=['#2e7956','#6689b0'];
 if(!c.rows.length)return `<section class="panel phase-comparison ${c.userComparison?'user-period-comparison':''}"><h2>${esc(c.title)}</h2><p>${esc(c.note)}</p><div class="empty">当前周期暂无可比较数据</div>${c.unassignedQuality?`<div class="note">无法确定所属市场：待归属 ${c.unassignedQuality.pendingCount} 笔，未分配到任何市场。${businessQualityBadge(c.unassignedQuality,index,null)}</div>`:''}</section>`;
 const sort=businessSortSelection(c),orderedRows=orderedBusinessRows(c,sort,label),rowHeight=Math.max(...[...groups.values()].map(cols=>cols.length))*24+12;
 const color=(col,v)=>v==null?'#89988d':isPnl(col)?Number(v)<0?'#d84545':Number(v)>0?'#25854f':'#89988d':palette[c.columns.filter(x=>x.unit===col.unit&&!isPnl(x)).indexOf(col)%palette.length];
 const summaryColumns=['orders','filled','volume',c.columns.some(col=>col.key==='realizedPnl')?'realizedPnl':'pnl'].map(key=>c.columns.find(col=>col.key===key)).filter(Boolean);
 const summaryLabels={orders:'下单数',filled:'成交数',volume:'成交金额',realizedPnl:'已实现盈亏',pnl:'已实现盈亏分量'};
 const tip=row=>summaryColumns.map(col=>({label:summaryLabels[col.key],value:row.values[col.key]==null?'—（暂无可计算数据）':num(row.values[col.key],col.unit==='USDT'?2:0)+' '+col.unit,color:color(col,row.values[col.key])}));
 return `<section class="panel phase-comparison business-comparison"><div class="panel-head"><h2>${esc(c.title)}</h2><label class="business-sort-label">统一排序 <select class="button" data-business-sort="${index}" aria-label="${esc(c.title)}统一排序"><option value="name:asc" ${sort==='name:asc'?'selected':''}>名称顺序</option>${summaryColumns.flatMap(col=>['desc','asc'].map(direction=>{const value=col.key+':'+direction;return `<option value="${value}" ${sort===value?'selected':''}>${summaryLabels[col.key]} · ${direction==='desc'?'从高到低':'从低到高'}</option>`;})).join('')}</select></label></div><p>${esc(c.note)}</p>${c.unassignedQuality?`<div class="note">无法确定所属市场：待归属 ${c.unassignedQuality.pendingCount} 笔，未计入任何市场的待归属笔数。${businessQualityBadge(c.unassignedQuality,index,null)}</div>`:''}<div class="phase-unit-grid">${[...groups.values()].map(cols=>{
 const unit=cols[0].unit,pnl=isPnl(cols[0]),values=cols.flatMap(col=>c.rows.map(row=>row.values[col.key])).filter(v=>v!=null&&Number.isFinite(Number(v))).map(Number),low=Math.min(0,...values),high=Math.max(0,...values),rough=Math.max(Math.abs(low),high,1)/4,magnitude=10**Math.floor(Math.log10(rough)),step=Math.max(unit==='USDT'?.01:1,Math.ceil(rough/magnitude)*magnitude),min=Math.floor(low/step)*step,max=Math.max(step,Math.ceil(high/step)*step),span=max-min,x=v=>(v-min)/span*100,zero=x(0),ticks=Array.from({length:Math.round(span/step)+1},(_,i)=>min+i*step);
 return `<div class="phase-unit-group"><h3>${pnl?'已实现盈亏对比':unit==='人'?'交易参与人数对比':unit==='笔'?'下单与成交订单对比':'实际成交金额对比'}（${esc(unit)}）</h3><div class="business-legend">${pnl?'<span style="color:#25854f">● 盈利</span><span style="color:#d84545">● 亏损</span>':cols.map((col,j)=>`<span style="color:${palette[j%2]}">● ${esc(col.label)}</span>`).join('')}</div><div class="business-rows">${orderedRows.map(({row,r})=>{const attrs=`data-tip="${esc(label(row))}" data-tip-date="${esc(label(row))}" data-tip-series="${esc(JSON.stringify(tip(row)))}" ${qualityAttrs(row,index,r)}`;return `<div class="business-row" data-business-row="${r}" ${attrs} tabindex="0" aria-label="${esc(label(row)+'：'+tip(row).map(item=>item.label+' '+item.value).join('；'))}"><div class="business-name">${esc(label(row))}${pnl?businessQualityBadge(row.dataQuality,index,r):''}</div><div class="business-bars" style="height:${rowHeight}px">${ticks.map(v=>`<i class="business-gridline${v===0?' business-zero':''}" style="left:${x(v)}%"></i>`).join('')}${cols.map((col,j)=>{const value=row.values[col.key],k=c.columns.indexOf(col);if(value==null)return `<span class="business-missing" style="top:${j*24}px">— 暂无可计算数据</span>`;const v=Number(value);return `<button class="business-bar" style="left:${Math.min(x(v),zero)}%;width:${Math.abs(x(v)-zero)}%;top:${j*24+6}px;background:${color(col,v,j)}" data-insight-link="${index}" data-insight-row="${r}" data-insight-column="${k}" aria-label="${esc(label(row)+' '+col.label+' '+num(v,2)+' '+unit+'，查看明细')}"></button>`;}).join('')}</div><div class="business-values">${cols.map(col=>`<span style="color:${color(col,row.values[col.key])}">${row.values[col.key]==null?'—':num(row.values[col.key],unit==='USDT'?2:0)}</span>`).join('')}</div></div>`;}).join('')}</div><div class="business-axis"><div>${ticks.map(v=>`<span style="left:${x(v)}%">${num(v,2)}</span>`).join('')}</div></div><p class="phase-hint">${pnl?'以 0 为基线；仅已归属可计算盈亏，缺失显示 —。':'悬浮查看同一对象各项指标，点击柱子查看明细。'}</p></div>`;
 }).join('')}</div></section>`;
}
function comparisonSummary(c,i){
 if(c.businessComparison)return businessComparisonPanel(c,i);
 if(c.agentParticipation||c.userParticipation)return participationPanel(c,i);
 if(c.phaseComparison||c.title==='周期前后段参与对比')return c.collapsedComparison?`<details class="period-inner-details"><summary>查看周期内前后半段变化</summary>${phaseComparison(c,i)}</details>`:phaseComparison(c,i);
 return `<section class="panel comparison-summary"><div class="panel-head"><h2>${esc(c.title)}</h2></div><p>${esc(c.note)}</p>${c.highlights?.length?`<div class="insight-highlights">${c.highlights.map(text=>`<span>${esc(text)}</span>`).join('')}</div>`:''}<div class="table-wrap"><table><thead><tr><th>比较对象</th>${c.columns.map(col=>`<th>${esc(col.label)}${col.unit?`<small>（${esc(col.unit)}）</small>`:''}</th>`).join('')}</tr></thead><tbody>${c.rows.map((row,j)=>`<tr><th scope="row">${esc(c.labelType==='market'?marketName(row.name):row.name)}${row.description?`<small>${esc(row.description)}</small>`:''}</th>${c.columns.map((col,k)=>{const value=row.values[col.key],text=num(value,col.digits??(['USDT','%'].includes(col.unit)?2:0)),link=value!=null&&row.links?.[col.key];return `<td class="${col.key.includes('Pnl')||col.key==='pnl'?Number(value)<0?'down':'up':''}">${link?`<button class="summary-link" data-insight-link="${i}" data-insight-row="${j}" data-insight-column="${k}" aria-label="查看${esc(row.name)}${esc(col.label)}明细">${text} ↗</button>`:text}</td>`;}).join('')}</tr>`).join('')}</tbody></table>${c.rows.length?'':'<div class="empty">当前周期暂无可比较数据</div>'}</div></section>`;
}
function orderComboPanel(c,index){
 const rows=c.rows,keys=['orders','filled','failed'],w=960,h=350,left=72,right=88,top=32,bottom=54,pw=w-left-right,ph=h-top-bottom;
 const niceMax=(value,integer=false)=>{if(value<=0)return integer?4:1;const step=value/4,power=10**Math.floor(Math.log10(step)),scaled=step/power;return Math.max(integer?1:0,([1,2,2.5,5,10].find(n=>n>=scaled)||10)*power)*4;};
 const countMax=niceMax(Math.max(0,...rows.flatMap(r=>keys.map(k=>Number(r[k]||0)))),true),amountMax=niceMax(Math.max(0,...rows.map(r=>Number(r.volume||0))));
 const x=i=>left+(i+.5)*pw/rows.length,y=(value,max)=>top+ph-Number(value)/max*ph,color=key=>c.seriesColors[key];
 const attrs=(r,i,key)=>`${trendHoverAttrs({...c,linkedHover:true},index,i)} data-tip="${esc(r.date)}" data-drill-chart="${index}" data-drill-row="${i}" data-drill-metric="${key}" tabindex="0" role="button" aria-label="${esc(r.date+' '+c.seriesLabels[key]+' '+num(r[key],key==='volume'?2:0)+(key==='volume'?' USDT':' 笔')+'，查看明细')}"`;
 const grid=Array.from({length:5},(_,i)=>{const yy=top+ph-i*ph/4;return `<line x1="${left}" x2="${w-right}" y1="${yy}" y2="${yy}"/><text x="${left-12}" y="${yy+4}" text-anchor="end">${num(countMax*i/4)}</text><text x="${w-right+12}" y="${yy+4}">${num(amountMax*i/4,2)}</text>`;}).join('');
 const stride=state.range==='7d'?1:state.range==='30d'?2:Math.max(1,Math.ceil(rows.length/10)),groupWidth=Math.min(56,pw/Math.max(1,rows.length)*.75),bw=groupWidth/3;
 const hits=rows.map((r,i)=>`<g class="registration-day" data-linked-date="${esc(r.date)}"><rect class="registration-hit" x="${left+i*pw/rows.length}" y="${top}" width="${pw/rows.length}" height="${ph+28}" fill="transparent" ${trendHoverAttrs({...c,linkedHover:true},index,i)} data-tip="${esc(r.date)}"/><line class="registration-guide" x1="${x(i)}" x2="${x(i)}" y1="${top}" y2="${top+ph}" stroke="#8ea18e" stroke-dasharray="3 3" pointer-events="none"/></g>`).join('');
 const bars=rows.map((r,i)=>keys.map((key,j)=>r[key]==null?'':`<rect class="time-series-bar" x="${x(i)-groupWidth/2+j*bw}" y="${y(r[key],countMax)}" width="${bw*.88}" height="${Number(r[key])/countMax*ph}" fill="${color(key)}" rx="2" ${attrs(r,i,key)}/>`).join('')).join('');
 let pen=false;const path=rows.map((r,i)=>{if(r.volume==null){pen=false;return '';}const part=`${pen?'L':'M'} ${x(i)} ${y(r.volume,amountMax)}`;pen=true;return part;}).join(' ');
 const dots=rows.map((r,i)=>r.volume==null?'':`<g ${attrs(r,i,'volume')}><circle cx="${x(i)}" cy="${y(r.volume,amountMax)}" r="10" fill="transparent"/><circle cx="${x(i)}" cy="${y(r.volume,amountMax)}" r="4" fill="white" stroke="${color('volume')}" stroke-width="2"/></g>`).join('');
 const dates=rows.map((r,i)=>i%stride===0||i===rows.length-1?`<line x1="${x(i)}" x2="${x(i)}" y1="${top+ph}" y2="${top+ph+5}" stroke="#8ea18e"/><text x="${x(i)}" y="${h-28}" text-anchor="middle">${esc(r.date.slice(5))}</text>`:'').join('');
 return `<section class="panel linked-trend full-width-chart order-combo-panel" data-chart-panel="${index}"><h2>${esc(c.title)}</h2><div class="ops-model-legend">${[...keys,'volume'].map(key=>`<span style="color:${color(key)}">${key==='volume'?'─●─':'■'} ${esc(c.seriesLabels[key])}（${key==='volume'?'右轴 · USDT':'左轴 · 笔'}）</span>`).join('')}</div>${rows.length?`<div class="ops-chart"><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="订单数柱状与成交金额折线双纵轴组合图"><g class="ops-grid">${grid}</g><text x="${left}" y="17">订单数（笔）</text><text x="${w-right}" y="17" text-anchor="end">成交金额（USDT）</text>${hits}${bars}<path d="${path}" fill="none" stroke="${color('volume')}" stroke-width="2" pointer-events="none"/>${dots}${dates}<text x="${w/2}" y="${h-5}" text-anchor="middle">日期（北京时间）</text></svg></div>`:'<div class="empty">暂无可用数据</div>'}</section>`;
}
function linkedTrendPanel(c,i){if(c.orderCombo)return orderComboPanel(c,i);const barMode=!!trendBarModes[chartModeKey(c)];const select=(choices,selected,unit)=>c.hideDrillSelect?'':`<label class="linked-drill-label">点击日期查看 <select class="button" data-insight-drill="${i}" ${unit!==undefined?`data-insight-unit="${unit}"`:''}>${choices.map(choice=>`<option value="${esc(choice.key)}" ${selected===choice.key?'selected':''}>${esc(choice.label)}</option>`).join('')}</select></label>`;return `<section class="panel linked-trend ${c.unitGroups?'linked-unit-card':c.mergedFinance?'merged-finance-trend':''}" data-chart-panel="${i}"><div class="panel-head"><h2>${esc(c.title)}</h2><button class="button" data-chart-toggle="${i}">${barMode?'切换折线':'切换柱状'}</button></div>${c.hideNote||['注册与交易参与趋势','Agent 创建、下单与成交每日对照'].includes(c.title)?'':`<p>${esc(c.note)}</p>`}<div class="insight-highlights">${(c.highlights||[]).map(text=>`<span>${esc(text)}</span>`).join('')}</div>${c.unitGroups?`<div class="linked-unit-grid">${c.unitGroups.map((group,j)=>`<div class="linked-unit"><h3>${esc(group.title)}（${esc(group.unit)}）</h3>${select(group.drillChoices,group.drillKey||group.key,j)}${chart({...c,...group,type:'line',barMode,linkedHover:true,defaultDrillKey:group.drillKey||group.key},i)}</div>`).join('')}</div>`:select(c.drillChoices,c.drillKey||c.drillChoices[0].key)+chart({...c,type:'line',barMode,linkedHover:true},i)}</section>`;}

function analysisPanel(c,i){
 if (state.view === 'user-balances' && c.key === 'netAllocated') {
  return `<section class="panel full-width-chart"><div class="panel-head"><h2>${esc(c.title)}</h2>
   <select class="button" id="net-allocation-range" aria-label="净分配趋势范围">
    <option value="7d" ${state.range !== '30d' ? 'selected' : ''}>近 7 天</option>
    <option value="30d" ${state.range === '30d' ? 'selected' : ''}>近 30 天</option>
   </select></div>
   <p>按北京时间统计每天的分配减回收，负值表示当天回收更多。</p>
   ${chart(c,i)}
  </section>`;
 }
 if(c.type==='comparisonSummary')return comparisonSummary(c,i);
 if(c.type==='linkedTrend')return linkedTrendPanel(c,i);

 if(c.type==='strategyAnalysis')return strategyAnalysisPanel(c,i);
 if(c.type==='modelComparison')return modelComparisonPanel(c,i);
 if(c.type==='unavailable')return `<section class="panel"><div class="panel-head"><h2>${esc(c.title)}</h2></div><div class="empty">${esc(c.note)}</div><p>${esc(c.reason)}</p></section>`;
 if(['funnel','contribution','progress'].includes(c.type))return overviewProgressPanel(c,i);
 if(c.type==='retention')return retentionPanel(c);
 if(['dailyOrders','trend','comparison','orderTrend'].includes(c.type)||(state.view==='users'&&c.key==='registered')||(state.view==='overview'&&c.key==='volume'))return registrationPanel(c,i);
 const switchable=['line','multi'].includes(c.type),barMode=!!trendBarModes[chartModeKey(c)];
 return `<section class="panel${(c.fullWidth||c.title==='平台各模型每日现金余额')?' full-width-chart':c.title==='比赛盈亏排名'?' market-ranking':c.title==='每日累计订单数'?' market-order-count':c.title==='每日累计下单金额'?' market-order-amount':''}" data-chart-panel="${i}"><div class="panel-head"><h2>${esc(c.title)}</h2>${switchable?`<button class="button" data-chart-toggle="${i}" aria-label="${esc(c.title)}：${barMode?'切换折线':'切换柱状'}">${barMode?'切换折线':'切换柱状'}</button>`:''}</div><p>${esc(c.note||c.unit)}${c.previousKey?(barMode?' · 深绿本期 / 浅绿上期对齐':' · 实线本期 / 虚线上期对齐'):''}${c.filter?' · 点击图形查看对应明细':''}</p>${c.title==='比赛盈亏排名'?eventUnknownNotice():''}${chart({...c,barMode},i)}${c.footnotes?.length?`<div class="note chart-semantics"><strong>总账户余额（账户总价值）＝现金余额＋持仓当前价值</strong>${c.footnotes.map(note=>`<p>${esc(note)}</p>`).join('')}</div>`:''}</section>`;
}
function retentionPanel(c){return `<section class="panel retention-panel"><h2>${esc(c.title)}</h2><p>注册周批次 · 按真实成交活跃计算 · 未成熟不记 0</p><div class="table-wrap"><table><thead><tr><th>注册批次（周起始）</th><th>样本</th><th>D1</th><th>D7</th><th>D30</th></tr></thead><tbody>${c.rows.map(r=>`<tr><td>${esc(r.name)}</td><td>${num(r.sample)}</td>${r.cells.map(cell=>`<td><span class="retention-cell ${cell.rate==null?'observing':''}" style="${cell.rate==null?'':'background:rgba(76,137,96,'+(.08+cell.rate/100*.45)+')'}" data-tip="${esc('D'+cell.days+'：已成熟 '+cell.eligible+' 人，成交 '+cell.returned+' 人，观察中 '+cell.observing+' 人')}">${cell.rate==null?'观察中':num(cell.rate,1)+'%'}${cell.rate!=null&&cell.observing?'<small>部分成熟</small>':''}</span></td>`).join('')}</tr>`).join('')}</tbody></table></div>${c.rows.length?'':'<div class="empty">当前没有可用注册批次</div>'}<p>每列分母为观察日已完整结束的用户；悬浮查看样本量。</p></section>`;}
function detailPager(){return `<div class="pager"><span>第 ${data.page} 页 / ${Math.max(1,Math.ceil(data.total/data.pageSize))} 页 · 全量排序</span><div><button class="button" data-export>导出 CSV</button><button data-page="${data.page-1}" ${data.page<=1?'disabled':''}>上一页</button><button data-page="${data.page+1}" ${data.page*data.pageSize>=data.total?'disabled':''}>下一页</button></div></div>`;}
function orderDetailsTable(){return `<section class="panel ops-table prototype-order-table"><div class="panel-head"><h2>订单明细 <small>${num(data.total)} 条</small></h2><div class="prototype-actions"><select class="button" data-order-sort aria-label="订单排序"><option value="createdAt" ${data.sort!=='amount'?'selected':''}>按创建时间</option><option value="amount" ${data.sort==='amount'?'selected':''}>按成交金额</option></select><button class="button" data-sort="${data.sort==='amount'?'amount':'createdAt'}">${data.direction==='asc'?'升序 ↑':'降序 ↓'}</button></div></div><div class="table-wrap"><table><thead><tr><th>订单 / 创建时间</th><th>用户 / Agent</th><th>赛事</th><th>策略 / 已成交方向</th><th>当前状态</th><th>请求额 USDT</th><th>截至期末成交额 USDT</th><th>失败原因</th></tr></thead><tbody>${data.items.map((r,i)=>`<tr><td><button class="overview-user-link" data-record="${i}">${esc(r.id)}</button><small>${esc(date(r.createdAt))}</small></td><td>${esc(r.userEmail||'邮箱未获取')}<small>${esc(r.agentName||r.agentId)}</small></td><td>${esc(r.fixtureName)}<small>${esc(marketName(r.competition))}</small></td><td>${esc(businessLabel(r.positionMethod))}<small>${esc(r.side?r.side.split(' / ').map(businessLabel).join(' / '):'—')}</small></td><td><span class="overview-stage ${r.state==='FAILED'?'failed':r.state==='FILLED'?'':'pending'}">${esc(businessLabel(r.state))}</span></td><td>${num(r.requestedStake,2)}</td><td>${num(r.amount,2)}</td><td>${esc(r.failureReason||r.failureSummary||'—')}</td></tr>`).join('')}</tbody></table></div>${data.items.length?'':'<div class="empty">未找到匹配订单，请调整筛选。</div>'}${detailPager()}</section>`;}
function eventPerformanceTable(){const rows=data.eventRows||[],pages=Math.max(1,Math.ceil(rows.length/10));eventPage=Math.min(eventPage,pages);return `<section class="panel ops-table" id="event-performance"><h2>赛事下单表现</h2><p>按本期成交额降序 · 下单按创建时间，成交按流水时间 · 点击赛事筛选整页</p><div class="table-wrap"><table><thead><tr><th>赛事</th><th>下单用户</th><th>下单订单</th><th>有成交订单</th><th>失败订单</th><th>失败率</th><th>成交额 USDT</th></tr></thead><tbody>${rows.slice((eventPage-1)*10,eventPage*10).map(r=>`<tr><td>${r.id?`<button class="overview-user-link" data-event-filter="${esc(r.id)}">${esc(r.fixtureName)}</button>`:esc(r.fixtureName)}<small class="event-market">${esc(marketName(r.competition))}</small></td><td>${num(r.users)}</td><td>${num(r.orders)}</td><td>${num(r.filled)}</td><td>${num(r.failed)}</td><td>${r.rate==null?'—':num(r.rate,2)+'%'}</td><td>${num(r.volume,2)}</td></tr>`).join('')}</tbody></table></div>${rows.length?'':'<div class="empty">暂无赛事数据</div>'}<div class="pager"><span>共 ${num(rows.length)} 场 · 第 ${eventPage} / ${pages} 页</span><div><button data-event-page="${eventPage-1}" ${eventPage<=1?'disabled':''}>上一页</button><button data-event-page="${eventPage+1}" ${eventPage>=pages?'disabled':''}>下一页</button></div></div></section>`;}
document.addEventListener('click',e=>{
 const button=e.target.closest('[data-participation-unit]');if(!button)return;
 const index=Number(button.dataset.participationChart),c=data.charts[index],unit=button.dataset.participationUnit;
 participationUnits[state.view+':'+c.title]=unit;
 button.closest('.agent-participation,.user-participation').outerHTML=participationPanel(c,index);
 tooltip.style.display='none';
 document.querySelector(`[data-participation-chart="${index}"][data-participation-unit="${unit}"]`)?.focus({preventScroll:true});
});
document.addEventListener('change',e=>{
 const select=e.target.closest('[data-business-sort]');if(!select)return;
 const index=Number(select.dataset.businessSort),c=data.charts[index];
 saveBusinessSort(c,select.value);
 select.closest('.business-comparison').outerHTML=businessComparisonPanel(c,index);
 tooltip.style.display='none';
 document.querySelector(`[data-business-sort="${index}"]`)?.focus({preventScroll:true});
});
document.addEventListener('change',e=>{if(e.target.hasAttribute('data-insight-drill')){const c=data.charts[Number(e.target.dataset.insightDrill)];if(e.target.dataset.insightUnit!==undefined){c.unitGroups[Number(e.target.dataset.insightUnit)].drillKey=e.target.value;e.target.closest('[data-chart-panel]').outerHTML=analysisPanel(c,Number(e.target.dataset.insightDrill));}else c.drillKey=e.target.value;return;}if(e.target.hasAttribute('data-order-trend')){orderTrendMetric=e.target.value;const index=Number(e.target.dataset.orderTrend);e.target.closest('[data-registration-panel]').outerHTML=registrationPanel(data.charts[index],index);tooltip.style.display='none';}if(e.target.hasAttribute('data-order-sort')){state.sort=e.target.value;state.page=1;load();}});
document.addEventListener('click',e=>{const t=e.target.closest('button');if(!t)return;if(t.dataset.eventPage){eventPage=Number(t.dataset.eventPage);$('#event-performance').outerHTML=eventPerformanceTable();}if(t.dataset.eventFilter){navigateDetail({view:'event-analysis',filters:{event:[t.dataset.eventFilter]}});}});

const tableTabSelections={};
function setupTableTabs(){
 const content=$('#content'),tables=[...content.querySelectorAll('table')];if(tables.length<2)return;
 const sections=[...new Set(tables.map(t=>t.closest('section.panel')).filter(Boolean))];if(sections.length<2)return;
 const host=document.createElement('section');host.className='table-tabs';
 const tabs=document.createElement('div');tabs.className='table-tab-list';tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','数据表格');host.append(tabs);
 if(['users','agents','orders','platform','events'].includes(state.view))sections[0].before(host);
 else {const anchor=content.querySelector('.attribution-note')||content.querySelector('details.note');anchor?content.insertBefore(host,anchor):content.append(host);}
 sections.forEach((section,i)=>{
  const title=section.querySelector('h2')?.cloneNode(true);title?.querySelectorAll('small').forEach(x=>x.remove());const label=(title?.textContent||'数据明细').replace(/\s*·.*$/,'').trim();
  let panel=section;
  if(section.querySelector('svg')){panel=document.createElement('section');panel.className='panel ops-table';const heading=document.createElement('h2');heading.textContent=label+'明细';panel.append(heading);section.querySelectorAll('.table-wrap').forEach(w=>panel.append(w));}
  const wrapper=document.createElement('div');wrapper.id='table-panel-'+i;wrapper.setAttribute('role','tabpanel');wrapper.setAttribute('aria-labelledby','table-tab-'+i);wrapper.append(panel);host.append(wrapper);
  const b=document.createElement('button');b.id='table-tab-'+i;b.type='button';b.textContent=label;b.dataset.tableTab=i;b.setAttribute('role','tab');b.setAttribute('aria-controls',wrapper.id);tabs.append(b);
 });
 const activate=index=>{tableTabSelections[state.view]=index;[...tabs.children].forEach((b,i)=>{const active=i===index;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;host.querySelector('#table-panel-'+i).hidden=!active;});tooltip.style.display='none';};
 activate(Math.min(tableTabSelections[state.view]||0,sections.length-1));
 tabs.addEventListener('click',e=>{const b=e.target.closest('[data-table-tab]');if(b)activate(Number(b.dataset.tableTab));});
 tabs.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const current=tableTabSelections[state.view]||0,index=e.key==='Home'?0:e.key==='End'?sections.length-1:(current+(e.key==='ArrowRight'?1:-1)+sections.length)%sections.length;activate(index);tabs.children[index].focus();});
}
function routeHash(){const p=params();p.delete('view');return '#'+state.view+'?'+p.toString();}
function restoreRoute(){state.view=navigationView();const p=new URLSearchParams(location.hash.split('?')[1]||'');state.range=p.get('range')||state.range;state.page=Number(p.get('page')||1);state.sort=p.get('sort')||'';state.direction=p.get('direction')||'desc';state.filters={};for(const key of new Set(p.keys()))if(!['range','page','sort','direction','from','to'].includes(key))state.filters[key]=key==='q'?p.get(key):p.getAll(key);if(p.get('from'))$('#from').value=p.get('from');if(p.get('to'))$('#to').value=p.get('to');$('#custom').hidden=state.range!=='custom';}
function navigateDetail(target){
 if(!target?.view)return;
 history.replaceState(null,'',routeHash());
 const origin=state.view;delete state.filters.comparisonFrom;delete state.filters.comparisonTo;state.view=target.view;state.filters={...((origin==='user-balances'||origin==='agent-creation'&&target.view!==origin)?{}:state.filters),...target.filters};
 if(!['user-list','user-details'].includes(state.view))delete state.filters.population;
 if(state.view!=='agents')delete state.filters.agentActivity;
 if(!['order-list','platform-orders'].includes(state.view))delete state.filters.orderBasis;
 if(state.view!=='executions')delete state.filters.executionKind;

 if(['overview','users','user-list','user-details','agents','funds'].includes(origin)&&state.filters.q)state.filters.searchScope=['users'];
 if(target.window){state.range='custom';$('#from').value=target.window.from;$('#to').value=target.window.to;}
 if(target.day){state.range='custom';$('#from').value=target.day;$('#to').value=target.day;}
 if(target.throughDay){state.range='custom';$('#from').value=new Date(new Date(data.range.from).getTime()+28800000).toISOString().slice(0,10);$('#to').value=target.throughDay;}
 $('#custom').hidden=state.range!=='custom';state.page=1;state.sort='';state.direction='desc';
 const group=groups.find(([,id,children])=>id===state.view||children.some(([,key])=>key===state.view));if(group)collapsedGroups[group[1]]=false;renderNav();
 history.pushState(null,'',routeHash());const detailRoute=location.hash;load().then(()=>{if(!['agents','funds','agent-creation'].includes(target.view)||location.hash!==detailRoute)return;const detail=document.querySelector('.ops-table'),panel=detail?.closest('[role=tabpanel]');if(panel)document.querySelector(`[aria-controls="${panel.id}"]`)?.click();detail?.scrollIntoView({block:'start'});});
}
function prepareChartLinks(charts){for(const c of charts){if(c.type==='funnel')c.filter='cohort';if(c.type==='pie'&&!c.filter)c.filter='market';if(c.title==='比赛盈亏排名')c.filter='event';if(state.view==='quality'&&c.title==='归属异常分布')c.filter='attribution';}}
function detailShortcut(){const target={overview:'user-details',users:'user-details','user-list':'user-details',orders:'order-list',failures:'order-list',platform:'platform-orders','platform-pnl':'platform-pnl-details'}[state.view];return target?`<div class="detail-entry"><button class="button" data-detail-view="${target}">查看${names[target]} ↗</button></div>`:'';}
const populationLabels={'snapshot-registered':'本期注册用户','snapshot-bound':'本期注册 · 当前已绑定','snapshot-configured':'本期注册 · 当前已配置','snapshot-traded':'本期注册 · 当前已成交',registered:'本期新增注册',registeredEnd:'截至期末注册',configured:'本期新配置',firstTraders:'本期首次成交',traded:'本期成交用户',ordered:'本期下单用户',boundEnd:'期末已绑定','cohort-registered':'成熟注册批次','cohort-bound':'成熟批次 · 7日内绑定','cohort-configured':'成熟批次 · 7日内配置','cohort-traded':'成熟批次 · 7日内成交'};
function renderDrillScope(){const entries=Object.entries(state.filters).filter(([key,v])=>key!=='searchScope'&&(Array.isArray(v)?v.some(Boolean):v));$('#scope').style.display=entries.length?'flex':'none';$('#scope').innerHTML=entries.map(([key,v])=>{const values=Array.isArray(v)?v:[v];const label=values.map(x=>['comparisonFrom','comparisonTo'].includes(key)?date(x):key==='coverage'?({RECORDED:'完整',PARTIAL:'不完整'}[x]||x):key==='attribution'&&x==='PENDING'?'待归属流水':key==='cohortStep'?({sample:'成熟注册用户',observing:'未满7天 · 观察中',bound:'7日内绑定',configured:'7日内绑定并创建Agent',ordered:'7日内首次下单',traded:'7日内首次成交'}[x]||x):key==='population'?populationLabels[x]||x:key==='registrationGroup'?({new:'本期新注册',existing:'期前已注册',unknown:'注册时间缺失'}[x]||x):key==='liveState'?(x==='true'?'已开启':'未开启'):key==='creationMode'?creationModeLabel(x):key==='market'?marketName(x):key==='orderBasis'?x==='traded'?'按成交日期':'按创建日期':key==='agentActivity'?x==='created'?'本期新建 Agent':x==='traded'?'本期成交 Agent':'本期下单 Agent':key==='executionKind'?x==='TRADE'?'成交流水':'结算流水':['owner','event','agent'].includes(key)?'已选择':businessLabel(x)).join('、');return `<button class="filter-chip" data-remove-filter="${esc(key)}">${esc(labels[key]||({comparisonFrom:'比较起始时刻',comparisonTo:'比较结束时刻（不含）',population:'用户人群',orderBasis:'订单时间口径',agentActivity:'Agent 活跃',executionKind:'流水类型',attribution:'归属状态',analysisState:'分析状态'})[key]||key)}：${esc(label)} ×</button>`;}).join('');}
async function load(){$('.toolbar').hidden=state.view==='user-balances';history.replaceState(null,'',routeHash());const id=++requestId;abort?.abort();abort=new AbortController();$('#refresh').disabled=true;$('#content').setAttribute('aria-busy','true');if(!data)$('#content').innerHTML='<div class="loading">正在读取数据…</div>';try{const res=await fetch('/api/operations?'+params(),{signal:abort.signal});if(res.status===401){location.replace('/login');return;}const next=await res.json();if(!res.ok)throw Error(next.error||'请求失败');if(id!==requestId)return;data=next;$('#title').textContent=names[state.view];$('#crumb').textContent=names[state.view];document.querySelectorAll('[data-nav]').forEach(a=>a.classList.toggle('active',a.dataset.nav===state.view));document.querySelectorAll('[data-range]').forEach(b=>b.classList.toggle('active',b.dataset.range===state.range));$('#source').textContent=`PG ${date(data.asOf)} · Clerk ${data.clerkStatus==='AVAILABLE'?date(data.clerkAsOf):'不可用，注册数据可能缺失'} · PG 缓存最多 60 秒`;
 if (state.view === 'user-balances') {
  const ledgerDate = data.snapshotAsOf ? `快照截至 ${date(data.snapshotAsOf)}` : `账本读取 ${date(data.asOf)}`;
  const clerk = data.clerkStatus === 'AVAILABLE' ? '' : ' · Clerk 不可用，邮箱可能缺失';
  $('#source').textContent = `${data.sourceLabel} · ${ledgerDate} · 链上余额读取 ${date(data.balanceAsOf)}${clerk}`;
 }
 if (state.view === 'agent-creation') {
  const catalogDate = data.snapshotAsOf ? `快照截至 ${date(data.snapshotAsOf)}` : `数据读取 ${date(data.asOf)}`;
  const modeStatus = data.hasCreationMode ? '' : ' · 当前数据源缺少首次创建模式字段';
  const clerkStatus = data.clerkStatus === 'AVAILABLE' ? '' : ' · Clerk 不可用，使用用户 ID';
  $('#source').textContent = `${data.sourceLabel} · ${catalogDate}${modeStatus}${clerkStatus}`;
 }
 if(state.view==='t30-review'){
  t30Filters();
  $('#content').innerHTML=t30Page();
  $('#source').textContent='按比赛时间筛选 · 北京时间';
  tooltip.style.display='none';
  return;
 }
 filters();const eventsPage=['events','event-analysis'].includes(state.view),mainCharts=state.view==='event-analysis'?[]:state.view==='analyses'?[...data.charts.filter(c=>c.title==='模型记录分布'),...data.charts.filter(c=>c.title!=='模型记录分布')]:state.view==='platform-pnl'?data.charts.filter(c=>c.type!=='linkedTrend'&&!c.periodComparison&&!c.phaseComparison):state.view==='events'?['比赛盈亏排名','每日累计订单数','每日累计下单金额'].map(title=>data.charts.find(c=>c.title===title)).filter(Boolean):state.view==='platform'?data.charts.filter(c=>c.type!=='linkedTrend'&&!c.periodComparison&&!c.phaseComparison&&!c.businessComparison):['agents','orders','funds','platform-pnl'].includes(state.view)?[...data.charts.filter(c=>c.type==='linkedTrend'),...data.charts.filter(c=>c.type==='comparisonSummary'),...data.charts.filter(c=>!['linkedTrend','comparisonSummary'].includes(c.type))]:data.charts;prepareChartLinks(mainCharts);$('#content').innerHTML=(state.view==='event-analysis'?'':cards())+`<div class="ops-charts ${state.view==='users'?'user-overview-grid':state.view==='analyses'?'analysis-distribution-grid':state.view==='failures'?'failure-chart-grid':state.view==='events'?'market-overview-grid':state.view==='platform'?'platform-comparison-grid':['overview','users','agents','orders'].includes(state.view)?'overview-chart-grid':''}">${mainCharts.map((c)=>{if(c.userSegmentation)return '';const i=data.charts.indexOf(c);if(state.view==='orders'){const titles=['订单状态分布','策略成交贡献','失败原因'],group=mainCharts.filter(item=>titles.includes(item.title));if(group.includes(c)){if(c!==group[0])return '';return `<div class="order-breakdown-row">${group.map(item=>analysisPanel(item,data.charts.indexOf(item))).join('')}</div>`;}}if(['users','agents'].includes(state.view)){const phase=mainCharts.find(c=>state.view==='users'?c.userComparison:c.phaseComparison),participation=mainCharts.find(c=>state.view==='users'?c.userParticipation:c.agentParticipation);if(phase&&participation){if(c===participation)return '';if(c===phase)return `<div class="user-comparison-row">${analysisPanel(c,i)}${analysisPanel(participation,data.charts.indexOf(participation))}</div>`;}}return analysisPanel(c,i);}).join('')}</div>`+(data.charts.some(c=>c.userSegmentation)?`<div class="ops-charts user-segmentation-charts">${data.charts.filter(c=>c.userSegmentation).map(c=>analysisPanel(c,data.charts.indexOf(c))).join('')}</div>`:'')+(detailViews.has(state.view)?table()+attributionNotice():detailShortcut())+singleEventPanel()+`<details class="note"><summary>指标口径与数据覆盖</summary>${data.notes.map(n=>`<p>${esc(n)}</p>`).join('')}</details>`;setupTableTabs();renderDrillScope();tooltip.style.display='none';}catch(e){if(e.name!=='AbortError'&&id===requestId)$('#content').innerHTML=`<div class="note error">${esc(e.message)}。请点击刷新重试。</div>`;}finally{if(id===requestId){$('#refresh').disabled=false;$('#content').removeAttribute('aria-busy');}}}
$('#content').addEventListener('change', event => {
 if (event.target.id !== 'net-allocation-range') return;
 state.range = event.target.value;
 load();
});
$('#filters').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);const preserved=Object.fromEntries(Object.entries(state.filters).filter(([key])=>!e.target.elements.namedItem(key)&&!e.target.querySelector('[data-filter-key="'+key+'"]')));state.filters=preserved;for(const key of new Set(f.keys()))state.filters[key]=key==='q'?f.get(key):f.getAll(key);state.page=1;load();};
document.addEventListener('change',e=>{const dropdown=e.target.closest('.ops-select');if(!dropdown)return;const selected=[...dropdown.querySelectorAll('input:checked')].map(input=>input.nextElementSibling.textContent);dropdown.querySelector('[data-filter-value]').textContent=selected.join('、')||(state.view==='t30-review'?'全部':'请选择');});
document.addEventListener('click',e=>{document.querySelectorAll('.ops-select[open]').forEach(dropdown=>{if(!dropdown.contains(e.target))dropdown.open=false;});});
document.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelectorAll('.ops-select[open]').forEach(dropdown=>{dropdown.open=false;dropdown.querySelector('summary').focus();});});
document.addEventListener('change',e=>{if(e.target.id==='saved'&&e.target.value!==''){const v=savedViews()[Number(e.target.value)];Object.assign(state,{filters:v.filters,sort:v.sort,direction:v.direction,page:1});load();}});
function positionTooltip(x,y){tooltip.style.left=Math.max(8,Math.min(innerWidth-tooltip.offsetWidth-8,x+15))+'px';tooltip.style.top=Math.max(8,Math.min(innerHeight-tooltip.offsetHeight-8,y+15))+'px';}
function highlightBusinessRow(target){
 const row=target?.closest?.('.business-row'),panel=row?.closest('.business-comparison');
 document.querySelectorAll('.business-row.is-linked-highlight').forEach(item=>item.classList.remove('is-linked-highlight'));
 if(panel)panel.querySelectorAll('.business-row').forEach(item=>item.classList.toggle('is-linked-highlight',item.dataset.businessRow===row.dataset.businessRow));
}
function highlightTrendDate(t){document.querySelectorAll('.is-linked-date').forEach(node=>node.classList.remove('is-linked-date'));const day=t?.closest?.('[data-linked-date]'),panel=day?.closest('.linked-trend');if(panel)panel.querySelectorAll('[data-linked-date]').forEach(node=>node.classList.toggle('is-linked-date',node.dataset.linkedDate===day.dataset.linkedDate));}
function mergedTrendChange(row,key,previousKey){
 if(row.dataQuality?.incomplete||row.previousDataQuality?.incomplete)return '数据不完整 · 暂不判断涨跌';
 if(!previousKey||row[key]==null||row[previousKey]==null)return '无上期可比数据';
 const current=Number(row[key]),previous=Number(row[previousKey]);
 if(!Number.isFinite(current)||!Number.isFinite(previous))return '无上期可比数据';
 if(previous===0)return current===0?'0.00%（持平）':'上期为 0，无法计算百分比';
 const change=(current-previous)/Math.abs(previous)*100;
 const transition=previous<0&&current>0?' · 转盈':previous>0&&current<0?' · 转亏':'';
 return (change>0?'+':'')+num(change,2)+'%'+transition;
}
function mergedTrendTooltip(c,row){
 const keys=[...new Set([...(c.tooltipSeriesKeys||c.seriesKeys||[]),...(c.unitGroups||[]).flatMap(group=>group.seriesKeys),...(c.previousKey?[c.previousKey]:[])])];
 const current=keys.filter(key=>!key.startsWith('previous'));
 const prior=key=>keys.find(candidate=>candidate==='previous'+key[0].toUpperCase()+key.slice(1))||(key===c.key?c.previousKey:null);
 const hasPrior=current.some(key=>prior(key));
 const unit=key=>c.tooltipUnits?.[key]||(c.unitGroups||[]).find(group=>group.seriesKeys.includes(key))?.unit||c.unit;
 const value=key=>key&&row[key]!=null?num(row[key],['人','个','笔'].includes(unit(key))?0:2)+' '+unit(key):'—';
 const color=key=>{const group=c.unitGroups?.find(group=>group.seriesKeys.includes(key))||c,colors=['#397bf1','#8959e9','#18b1a2','#f78b26','#e44396','#08a75c','#11a6c2','#8495ac'];return trendBarModes[chartModeKey(c)]&&c.signedSeries?.includes(key)?Number(row[key])<0?'#db4b45':'#38865a':c.seriesColors?.[key]||colors[Math.max(0,(group.seriesKeys||[]).indexOf(key))%colors.length];};
 return `<strong>${esc(row.date)}（北京时间）</strong><table class="merged-trend-tooltip"><thead><tr><th>指标</th><th>本期</th>${hasPrior?'<th>上期按天对齐</th><th>较上期变化</th>':''}</tr></thead><tbody>${current.map(key=>`<tr><th>${esc(c.tooltipLabels?.[key]||c.seriesLabels?.[key]||key)}</th><td style="color:${color(key)}">${esc(value(key))}</td>${hasPrior?`<td style="color:${color(prior(key))}">${esc(value(prior(key)))}</td><td class="merged-trend-change"><strong>${esc(mergedTrendChange(row,key,prior(key)))}</strong></td>`:''}</tr>`).join('')}</tbody></table>`;
}

function showTooltip(t,x,y){
 highlightBusinessRow(t);highlightTrendDate(t);
 if(t.dataset.trendChart!==undefined){const c=data.charts[Number(t.dataset.trendChart)],row=c?.rows[Number(t.dataset.trendRow)];tooltip.innerHTML=row?mergedTrendTooltip(c,row):'';}
 else if(t.dataset.phaseChart!==undefined){
 const c=data.charts[Number(t.dataset.phaseChart)],col=c.columns[Number(t.dataset.phaseColumn)];
 const related=phaseRelatedColumns(c,col);
 tooltip.innerHTML=`<table class="merged-trend-tooltip phase-paired-tooltip"><thead><tr><th>对比阶段</th>${related.map(item=>`<th>${esc(item.label)}<small>${esc(item.unit)}</small></th>`).join('')}</tr></thead><tbody>${c.rows.map((row,j)=>`<tr><th>${esc(row.name)}<small>${esc(row.description)}</small></th>${related.map(item=>{const digits=item.digits??(['USDT','%'].includes(item.unit)?2:0),value=row.values[item.key],known=value!=null&&Number.isFinite(Number(value));return `<td style="color:${phaseBarColor(item,value,j)}">${known?esc(num(value,digits)+' '+item.unit):'—'}${phaseQualityText(row,item.key)?`<small class="phase-quality-text">${esc(phaseQualityText(row,item.key))}</small>`:''}</td>`;}).join('')}</tr>`).join('')}<tr><th>${c.periodComparison?'本期较上期':c.userComparison?'后段较前段':'变化'}</th>${related.map(item=>`<td class="merged-trend-change"><strong>${esc(phaseComparisonChange(c,item))}</strong></td>`).join('')}</tr></tbody></table>`;
 }
 else if(t.dataset.tipSeries){const rows=JSON.parse(t.dataset.tipSeries);tooltip.innerHTML=`<strong>${esc(t.dataset.tipDate)}</strong><div class="ops-tooltip-series">${rows.map(r=>`<div style="color:${esc(r.color)}"><span>${esc(r.label)}</span><b>${esc(r.value)}</b></div>`).join('')}</div>`;}
 else tooltip.textContent=t.dataset.tip;
 if(t.dataset.qualityChart!==undefined||t.dataset.eventQuality!==undefined){const q=tooltipQuality(t);if(q){const box=document.createElement('div');box.className='chart-quality-tooltip';box.textContent=`数据不完整\n待归属流水：${q.pendingCount} 笔${q.summary?'\n'+q.summary:`（当日 ${q.dailyPendingCount} 笔，此前 ${q.historicalPendingCount} 笔）`}${q.issues.length?'\n'+q.issues.join('、'):''}\n${q.destination?'点击黄色 ! 查看对应流水':'暂无待归属流水；请检查成本、手续费或归属冲突'}`;tooltip.append(box);}}
 tooltip.style.display='block';positionTooltip(x,y);
}
document.addEventListener('pointerover',e=>{const t=e.target.closest('[data-tip]');if(t)showTooltip(t,e.clientX,e.clientY);});
document.addEventListener('pointermove',e=>{if(tooltip.style.display==='block')positionTooltip(e.clientX,e.clientY);});
document.addEventListener('pointerout',e=>{const t=e.target.closest('[data-tip]');if(t&&!t.contains(e.relatedTarget)){tooltip.style.display='none';highlightBusinessRow(e.relatedTarget);highlightTrendDate(e.relatedTarget);}});
document.addEventListener('focusin',e=>{const t=e.target.closest('[data-tip]');if(t){const box=t.getBoundingClientRect();showTooltip(t,box.x+box.width/2,box.y);}});
document.addEventListener('focusout',e=>{if(e.target.closest('[data-tip]')){tooltip.style.display='none';highlightBusinessRow(e.relatedTarget);highlightTrendDate(e.relatedTarget);}});
function drill(c,r,metric){if(!c||!r||!c.filter)return;const target=chartDestination(state.view,metric?{...c,key:metric,...(c.unitGroups?{drillKey:metric}:{})}:c,r,orderTrendMetric);if((c.key==='cumulativePnl'||c.cumulativeOrders)&&target.day){target.throughDay=target.day;delete target.day;}navigateDetail(target);}

function openQuality(t){const q=tooltipQuality(t);if(q?.destination)navigateDetail(q.destination);}
document.addEventListener('keydown',e=>{const marker=e.target.closest('[data-quality-open]');if(marker&&['Enter',' '].includes(e.key)){e.preventDefault();openQuality(marker);}});
document.addEventListener('keydown',e=>{const t=e.target.closest('[data-drill-chart]');if(t&&t.tagName!=='BUTTON'&&['Enter',' '].includes(e.key)){e.preventDefault();drill(data.charts[Number(t.dataset.drillChart)],data.charts[Number(t.dataset.drillChart)].rows[Number(t.dataset.drillRow)],t.dataset.drillMetric);}});
document.addEventListener('click',async e=>{const t=e.target.closest('button,[data-drill-chart],[data-quality-open]');if(!t)return;if(t.dataset.qualityOpen){openQuality(t);return;}if(t.dataset.pendingRow!==undefined){navigateDetail(data.items[Number(t.dataset.pendingRow)].pendingDestination);return;}if(t.dataset.insightLink!==undefined){const c=data.charts[Number(t.dataset.insightLink)],row=c.rows[Number(t.dataset.insightRow)],key=c.columns[Number(t.dataset.insightColumn)].key;navigateDetail(row.links[key]);return;}if(t.dataset.metric!==undefined){const metric=data.metrics[Number(t.dataset.metric)];const target=metric.destination||metricDestination(state.view,metric.key);if(target)navigateDetail(target);return;}if(t.dataset.detailView){navigateDetail({view:t.dataset.detailView,filters:state.view==='failures'?{status:['FAILED'],orderBasis:['created']}:{}});return;}if(t.dataset.removeFilter){delete state.filters[t.dataset.removeFilter];state.page=1;load();return;}if(t.dataset.chartToggle!==undefined){const index=Number(t.dataset.chartToggle),c=data.charts[index],key=chartModeKey(c);trendBarModes[key]=!trendBarModes[key];t.closest('[data-chart-panel]').outerHTML=analysisPanel(c,index);tooltip.style.display='none';return;}if(t.dataset.registrationToggle!==undefined){const index=Number(t.dataset.registrationToggle),key=state.view+':'+(data.charts[index].type==='orderTrend'?'orderTrend':data.charts[index].key);trendBarModes[key]=!trendBarModes[key];t.closest('[data-registration-panel]').outerHTML=registrationPanel(data.charts[index],index);tooltip.style.display='none';return;}if(t.dataset.selectEvent!==undefined){$('#single-event-analysis').innerHTML=singleEventBody(data.items[Number(t.dataset.selectEvent)]);return;}
 if(t.hasAttribute('data-clear')){state.filters={};state.page=1;load();}
 if(t.hasAttribute('data-save')){const name=prompt('视图名称');if(name){try{const views=JSON.parse(localStorage.getItem('arena-views')||'[]');views.push({name,view:state.view,filters:state.filters,sort:state.sort,direction:state.direction});localStorage.setItem('arena-views',JSON.stringify(views));filters();}catch{alert('无法保存视图，请检查浏览器存储权限');}}}
 if(t.dataset.sort){state.direction=(state.sort||data.sort)===t.dataset.sort&&data.direction==='desc'?'asc':'desc';state.sort=t.dataset.sort;state.page=1;load();}
 if(t.dataset.page){state.page=Number(t.dataset.page);load();}
 if(t.dataset.drillChart){const c=data.charts[Number(t.dataset.drillChart)];drill(c,c.rows[Number(t.dataset.drillRow)],t.dataset.drillMetric);}
 if(t.dataset.record!==undefined){const row=data.items[Number(t.dataset.record)];$('#detail-content').textContent=JSON.stringify(row,function(key,value){if(['ownerClerkUserId','clerkUserId'].includes(key)||key==='id'&&this===row&&['users','user-list','user-details','overview','funds'].includes(state.view))return undefined;if(state.view==='agent-creation')return key==='creationMode'?creationModeLabel(value):value;return key==='competition'?marketName(value):typeof value==='string'?attributionLabel(value):value;},2);$('#detail').querySelector('.ops-links')?.remove();$('#detail').querySelector('.ops-event-models')?.remove();if(row.models){const models=document.createElement('div');models.className='ops-event-models';models.innerHTML=row.models.map(m=>`<section class="model-viz"><h3>${esc(String(m.modelId).split('/').at(-1))}</h3><p>实际买入：${num(m.buyValue,2)} USDT</p><p>实际回款：${num(m.returnValue,2)} USDT</p><strong class="${Number(m.realizedPnl)<0?'down':'up'}">已实现盈亏：${num(m.realizedPnl,2)} USDT</strong></section>`).join('');$('#detail-content').before(models);}const owner=row.ownerClerkUserId||row.clerkUserId||(['users','user-list','user-details','overview','funds'].includes(state.view)?row.id:null);const links=[];if(owner&&state.view==='agent-creation')links.push(['用户详情','user-details','owner',owner]);if(owner)links.push(['用户订单','order-list','owner',owner],['用户 Agent','agents','owner',owner]);if(row.modelId)links.push([state.view.startsWith('platform')?'平台模型订单':'该模型用户订单',state.view.startsWith('platform')?'platform-orders':'order-list','model',row.modelId]);if(row.eventId)links.push(['本场用户订单','order-list','event',row.eventId]);const box=document.createElement('div');box.className='ops-links';links.forEach(([label,view,key,value])=>{const b=document.createElement('button');b.className='button';b.textContent=label;b.onclick=()=>{$('#detail').close();navigateDetail({view,filters:{[key]:[value]}});};box.append(b);});$('#detail').append(box);$('#detail').showModal();}
 if (t.hasAttribute('data-export')) {
  const view = state.view;
  t.disabled = true;
  try {
   const p = params();
   p.set('export', '1');
   const res = await fetch('/api/operations?' + p);
   if (!res.ok) throw Error('导出读取失败');
   const {columns, items} = await res.json();
   const csv = operationsCsv(columns, items, format);
   const url = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}));
   const link = document.createElement('a');
   link.href = url;
   link.download = view + '.csv';
   link.click();
   setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
   alert(err.message);
  } finally {
   t.disabled = false;
  }
 }
});
$('#close-detail').onclick=()=>$('#detail').close();$('#refresh').onclick=load;
window.addEventListener('hashchange',()=>{restoreRoute();const group=groups.find(([,id,children])=>id===state.view||children.some(([,key])=>key===state.view));if(group)collapsedGroups[group[1]]=false;renderNav();data=null;load();});
document.querySelectorAll('[data-range]').forEach(b=>b.onclick=()=>{delete state.filters.comparisonFrom;delete state.filters.comparisonTo;state.range=b.dataset.range;state.page=1;document.querySelectorAll('[data-range]').forEach(x=>x.classList.toggle('active',x===b));$('#custom').hidden=state.range!=='custom';if(state.range!=='custom')load();});$('#apply').onclick=()=>{delete state.filters.comparisonFrom;delete state.filters.comparisonTo;state.page=1;load();};
const today=new Date(Date.now()+28800000).toISOString().slice(0,10);$('#from').value=today;$('#to').value=today;
const logout=document.createElement('button');logout.className='button';logout.textContent='退出';logout.onclick=async()=>{await fetch('/auth/logout',{method:'POST'});location.replace('/login');};$('.header-right').replaceChildren(logout);restoreRoute();renderNav();load();
