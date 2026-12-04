export const leagueNames = Object.freeze({english_premier_league:'英超', 'La Liga':'西甲', 'Serie A':'意甲', Bundesliga:'德甲', 'Ligue 1':'法甲'});
const columns=['市场','赛事','比赛时间（北京）','T-30 目标时间','盘口采集完成时间','盘口主胜 %','盘口平局 %','盘口客胜 %','模型','分析时间','预测主胜 %','预测平局 %','预测客胜 %','下注方向','订单状态','下单 USDT','实际成交 USDT'];
const outcomes={home_win:'主胜',draw:'平局',away_win:'客胜'};
const states={FILLED:'已成交',FAILED:'失败',PENDING:'待处理',CANCELLED:'已取消',SUBMITTED:'已提交',PARTIAL:'部分成交',PARTIALLY_FILLED:'部分成交'};
const stamp=v=>v?new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):null;
const pct=v=>v==null?null:Number((100*Number(v)).toFixed(4));
export function reviewTable(events,quotes,analyses,params){
 const books=Map.groupBy(quotes,q=>q.canonicalEventId), forecasts=Map.groupBy(analyses,a=>a.canonicalEventId);
 const models=params.getAll('model').filter(Boolean),rows=[];
 for(const event of events){
  const book=Map.groupBy(books.get(event.eventId)||[],q=>q.windowId);
  const predictions=Map.groupBy(forecasts.get(event.eventId)||[],a=>a.windowId);
  const windows=new Set([...book.keys(),...predictions.keys()]);
  if(!windows.size)windows.add(null);
  for(const window of windows){
   const quotes=book.get(window)||[], prices=Object.fromEntries(quotes.filter(q=>q.marketProbabilityBasis==='YES_ASK1').map(q=>[q.canonicalOutcome,q.ask1]));
   for(const a of predictions.get(window)||[{}]){
    if(models.length&&!models.includes(a.modelId))continue;
    const probabilities=a.state==='COMPLETED'?a.outcomeProbabilities:{};
    const direction=a.decision==='NO_TRADE'?'不下注':[outcomes[a.canonicalOutcome]||a.canonicalOutcome,a.positionSide].filter(Boolean).join(' ')||a.decision||null;
    rows.push([leagueNames[event.market] ?? event.market,event.fixture,stamp(event.kickoffAt),stamp(quotes[0]?.targetAt),stamp(quotes.at(-1)?.captureCompletedAt),
     ...Object.keys(outcomes).map(k=>pct(prices[k])),a.modelId,stamp(a.analysisAt),...Object.keys(outcomes).map(k=>pct(probabilities?.[k])),direction,states[a.orderState]||a.orderState||'无订单',
     a.requestedStake==null?null:Number(a.requestedStake),a.filledAmount==null?null:Number(a.filledAmount)]);
   }
  }
 }
 return {columns,rows};
}
