'use strict';
const $ = selector => document.querySelector(selector);
const fields = {
  Channel: [],
  ChannelSheet: [{key:'GroupId',label:'电台 ID',placeholder:'先查询电台列表',required:true}],
  SheetMusic: [{key:'SheetId',label:'歌单 ID',placeholder:'先查询电台中的歌单',required:true}],
  SearchMusic: [{key:'Keyword',label:'搜索关键词',placeholder:'歌名或歌手，例如：薛之谦',required:true}],
  TrafficTrial: [{key:'MusicId',label:'歌曲 ID',placeholder:'从歌单歌曲结果中选择',required:true}]
};
const paged = new Set(['ChannelSheet','SheetMusic','SearchMusic']);
let busy = false;
let expires = 0;

function renderFields(values = {}) {
  const action = $('#action').value;
  $('#fields').replaceChildren();
  for (const field of fields[action]) {
    const label = document.createElement('label');
    label.htmlFor = field.key;
    label.textContent = `${field.label} · ${field.key}`;
    const input = document.createElement('input');
    Object.assign(input,{id:field.key,name:field.key,placeholder:field.placeholder,required:field.required,
      value:values[field.key] || '',maxLength:160,autocomplete:'off'});
    $('#fields').append(label,input);
  }
  if (paged.has(action)) {
    const wrapper = document.createElement('div');
    wrapper.className = 'two-fields';
    for (const [key,label,value,min,max] of [['Page','页码',1,1,1000],['PageSize','每页条数',10,5,20]]) {
      const cell = document.createElement('div');
      const title = document.createElement('label');
      title.htmlFor = key; title.textContent = label;
      const input = document.createElement('input');
      Object.assign(input,{type:'number',id:key,name:key,value:String(values[key]||value),min:String(min),max:String(max),required:true});
      cell.append(title,input);wrapper.append(cell);
    }
    $('#fields').append(wrapper);
  }
}

function updateBudget(budget) {
  if (!budget) return;
  $('#used').textContent = `${budget.used} / ${budget.limit}`;
  $('#limit').textContent = `${budget.date} · 本工具请求`;
  const root = $('#call-log');root.replaceChildren();
  if (!budget.calls.length) {root.textContent='还没有调用记录。';return;}
  for (const call of [...budget.calls].reverse()) {
    const row = document.createElement('div');row.className='call-row';
    for (const value of [call.time,call.action,call.code,call.elapsedMs===undefined?'—':`${call.elapsedMs} ms`]) {
      const span=document.createElement('span');span.textContent=value;row.append(span);
    }
    root.append(row);
  }
}

async function getStatus() {
  try {
    const response=await fetch('/api/status',{cache:'no-store'});
    const data=await response.json();
    if(!response.ok)throw new Error(data.error||'本机服务不可用');
    $('#connection').textContent=data.configured?'本机凭据已配置':'等待配置本机凭据';
    $('#app-id').textContent=`AppId ${data.appIdMasked}`;
    updateBudget(data.budget);
  } catch(error) {$('#connection').textContent=error.message;}
}

function stopAudio() {
  const audio=$('#audio');audio.pause();audio.removeAttribute('src');audio.load();
  $('#player-section').hidden=true;expires=0;
}

function selectAction(action,params) {
  $('#action').value=action;renderFields(params);
  $('#request-form').scrollIntoView({block:'center',behavior:'auto'});
  $('#fields input')?.focus({preventScroll:true});
}

function renderRecords(action, data) {
  const records=Array.isArray(data)?data:Array.isArray(data?.record)?data.record:[];
  $('#records').replaceChildren();
  for(const item of records) {
    let name,meta,target,params,label;
    if(action==='Channel') {
      name=item.groupName||'未命名电台';meta=`GroupId: ${item.groupId}`;
      target='ChannelSheet';params={GroupId:item.groupId};label='选这个电台';
    } else if(action==='ChannelSheet') {
      name=item.sheetName||'未命名歌单';meta=`${item.musicTotal??'—'} 首 · SheetId: ${item.sheetId}`;
      target='SheetMusic';params={SheetId:item.sheetId};label='查看歌单';
    } else if(action==='SheetMusic'||action==='SearchMusic') {
      name=item.musicName||'未命名歌曲';
      const artists=(item.artist||[]).map(a=>typeof a==='string'?a:a.name).filter(Boolean).join(' / ');
      meta=`${artists||'未提供歌手'} · ${item.duration??'—'} 秒 · ID: ${item.musicId}`;
      target='TrafficTrial';params={MusicId:item.musicId};label='获取试听';
    } else continue;
    const row=document.createElement('div');row.className='record';
    const copy=document.createElement('div');
    const title=document.createElement('strong');title.textContent=name;
    const subtitle=document.createElement('small');subtitle.textContent=meta;
    copy.append(title,subtitle);
    const button=document.createElement('button');button.type='button';button.textContent=label;
    button.addEventListener('click',()=>selectAction(target,params));
    if(!Object.values(params)[0])button.disabled=true;
    row.append(copy,button);$('#records').append(row);
  }
  return records.length;
}

function preparePlayer(data) {
  if(!data?.fileUrl)return false;
  let url;try{url=new URL(data.fileUrl);}catch{return false;}
  if(url.protocol!=='https:')return false;
  expires=Number(data.expires)||0;
  if(expires>0&&expires<1e12)expires*=1000;
  if(expires&&expires<=Date.now())return false;
  $('#audio').src=url.href;
  $('#player-section').hidden=false;
  $('#player-message').textContent=expires?`链接有效至 ${new Date(expires).toLocaleTimeString('zh-CN')}，点击播放器开始试听。`:'点击播放器开始试听；可用性以服务端返回为准。';
  return true;
}

$('#request-form').addEventListener('submit',async event=>{
  event.preventDefault();if(busy)return;
  const action=$('#action').value,version=$('#version').value;
  const params=Object.fromEntries(new FormData(event.currentTarget));
  busy=true;$('#send').disabled=true;$('#send').textContent='请求中…';
  stopAudio();$('#records').replaceChildren();
  $('#response-state').textContent='请求中';$('#response-state').className='tag';
  $('#result-summary').className='';$('#result-summary').textContent=`正在调用 ${action}，通常几秒内返回。`;
  $('#response-json').textContent='等待服务商响应…';
  try {
    const response=await fetch('/api/call',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action,params,version}),signal:AbortSignal.timeout(25000)});
    const result=await response.json();updateBudget(result.budget);
    if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
    const upstream=result.upstream;
    const success=Number(upstream.code)===10200||Number(upstream.code)===200;
    $('#response-state').textContent=`${upstream.code??'未知业务码'} · ${result.elapsedMs} ms`;
    $('#response-state').className=`tag ${success?'ok':'error'}`;
    $('#response-json').textContent=JSON.stringify(upstream,null,2);
    if(!success) {
      $('#result-summary').className='error';
      $('#result-summary').textContent=`服务商拒绝了本次请求：${upstream.msg||upstream.message||'请查看原始响应'}。未自动切换接口或重试。`;
      return;
    }
    const count=renderRecords(action,upstream.data);
    if(action==='TrafficTrial') {
      const available=preparePlayer(upstream.data);
      $('#result-summary').textContent=available?'已获取服务商的短期试听链接。点击下面的原生播放器验证真实发音。':'请求成功，但没有返回当前可用的 HTTPS 试听地址。请查看原始响应。';
    } else {
      $('#result-summary').textContent=count?`请求成功，本页返回 ${count} 条真实记录。${upstream.data?.meta?.totalCount!==undefined?`总记录数 ${upstream.data.meta.totalCount}。`:''}`:'请求成功，但本次没有匹配数据。这不代表接口失败，也不能据此推断正式曲库的覆盖范围。';
    }
  } catch(error) {
    $('#response-state').textContent='请求未完成';$('#response-state').className='tag error';
    $('#result-summary').className='error';$('#result-summary').textContent=error.message;
    $('#response-json').textContent=JSON.stringify({error:error.message},null,2);
  } finally {busy=false;$('#send').disabled=false;$('#send').textContent='发送请求 →';}
});

$('#action').addEventListener('change',()=>renderFields());
$('#refresh-status').addEventListener('click',getStatus);
$('#audio').addEventListener('play',()=>{
  if(expires&&Date.now()>=expires){stopAudio();$('#result-summary').textContent='试听链接已过期，请重新获取。';return;}
  $('#player-message').textContent='正在播放服务商测试片段。';
});
$('#audio').addEventListener('error',()=>{if($('#audio').getAttribute('src'))$('#player-message').textContent='音频未能播放，可能链接过期或网络受限。可以重新获取试听链接。';});
$('#audio').addEventListener('ended',()=>{$('#player-message').textContent='本次测试片段已播放结束。';});
window.addEventListener('pagehide',stopAudio);
renderFields();getStatus();
