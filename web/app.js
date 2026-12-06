'use strict';
const $ = id => document.getElementById(id);
const canvas = $('map'), ctx = canvas.getContext('2d');
let terrain, terrainRenderer = null, layers = {}, points = [], visible = [], selected = null, projectedPoints = [], frame = 0;
let angle = -.45, tilt = .83, zoom = 1, panX = 0, panY = 0, panMode = false, dragging = false, moved = false, lastX = 0, lastY = 0, startX = 0, startY = 0, dragPan = false;
const IMPACT_RADIUS = 100; // m — bán kính minh họa, chưa phải ngưỡng chính thức
// Mức ưu tiên kiểm tra: tự tính từ dữ liệu sẵn có (xem computePriority), KHÔNG phải cấp cảnh báo chính thức.
const LEVELS = {rat_cao:{name:'Rất cao',color:'#e2453a',min:55},cao:{name:'Cao',color:'#f0883a',min:40},trung_binh:{name:'Trung bình',color:'#e9c53f',min:25},thap:{name:'Thấp',color:'#4cb87a',min:0}};
const levelOf = p => p.prio ? p.prio.level : 'trung_binh';
const areaOf = p => String(p.xa_cu||'Chưa rõ').replace(/^P\.\s*/,'').trim() || 'Chưa rõ';
const hexRgb = hex => [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
const rgba = (hex,a) => `rgba(${hexRgb(hex).join(',')},${a})`;
const shadeHex = (hex,k) => `rgb(${hexRgb(hex).map(v=>Math.max(0,Math.min(255,Math.round(v*k)))).join(',')})`;
const bufCanvas = document.createElement('canvas'), bctx = bufCanvas.getContext('2d');
let impacted = new Set();
const escapeHTML = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const label = p => p.ten_diem || p.thon_ban || p.ma_vi_tri || 'Chưa có tên';
let fit=null, fit0=null, VIEW={s:1,ox:0,oy:0};
// Bounding box of the model (surface + soil walls) in unscaled screen units for the fixed camera.
function computeFit(){
  const ca=Math.cos(angle),sa=Math.sin(angle),st=Math.sin(tilt),ct=Math.cos(tilt);let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
  for(const row of terrain.worldGrid) for(const p of row){ if(!p) continue; const X=p[0]*ca-p[2]*sa, Z=p[0]*sa+p[2]*ca;
    for(const y of [p[1],-.055]){const Y=Z*st-y*ct;if(X<x0)x0=X;if(X>x1)x1=X;if(Y<y0)y0=Y;if(Y>y1)y1=Y;} }
  fit={cx:(x0+x1)/2,cy:(y0+y1)/2,w:x1-x0,h:y1-y0};
  if(!fit0) fit0={w:fit.w,h:fit.h};
}
function baseScale(w,h){return Math.min(w*.9/fit0.w,(h-60)*.9/fit0.h);}
function view(w,h){const s=baseScale(w,h)*zoom;return {s,ox:w/2+panX-fit.cx*s,oy:h/2+18+panY-fit.cy*s};}
function clampPan(){const w=canvas.clientWidth,h=canvas.clientHeight,s=baseScale(w,h)*zoom;
  if(zoom<=1){panX=panY=0;return;}
  const mx=Math.max(0,(fit.w*s-w*.9)/2+w*.05), my=Math.max(0,(fit.h*s-h*.9)/2+h*.05);
  panX=Math.max(-mx,Math.min(mx,panX));panY=Math.max(-my,Math.min(my,panY));}
function schedule() { if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(); }); }
function resize() { const r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2); canvas.width = Math.round(r.width*dpr); canvas.height = Math.round(r.height*dpr); ctx.setTransform(dpr,0,0,dpr,0,0); bufCanvas.width=canvas.width; bufCanvas.height=canvas.height; bctx.setTransform(dpr,0,0,dpr,0,0); schedule(); }
function terrainHeight(lon, lat) {
  const x = Math.round((lon-terrain.west)/(terrain.east-terrain.west)*(terrain.width-1));
  const y = Math.round((terrain.north-lat)/(terrain.north-terrain.south)*(terrain.height-1));
  for (let r=0;r<=5;r++) for (let dy=-r;dy<=r;dy++) for (let dx=-r;dx<=r;dx++) {
    const v = terrain.heights[y+dy]?.[x+dx]; if (v != null) return v;
  }
  return null;
}
function world(lon,lat,height) {
  const x = (lon-terrain.west)/(terrain.east-terrain.west)-.5;
  const z = ((terrain.north-lat)/(terrain.north-terrain.south)-.5)*.78;
  return [x, Math.max(0,(height-terrain.minHeight))*0.00065, z];
}
function project(p,w,h) {
  const [x,y,z]=p, ca=Math.cos(angle), sa=Math.sin(angle), x1=x*ca-z*sa, z1=x*sa+z*ca;
  return {x:VIEW.ox+x1*VIEW.s,y:VIEW.oy+(z1*Math.sin(tilt)-y*Math.cos(tilt))*VIEW.s,depth:z1*Math.cos(tilt)+y*Math.sin(tilt)};
}
function render() {
  if (!terrain||!fit) return;
  const w=canvas.clientWidth,h=canvas.clientHeight;ctx.clearRect(0,0,w,h);VIEW=view(w,h);
  const useImagery=terrainRenderer && terrainRenderer.render(angle,tilt,VIEW.s,VIEW.ox-w*.5,VIEW.oy-h*.54,true);
  if (!useImagery) {
  const rows=terrain.heights, grid=terrain.worldGrid.map(row=>row.map(p=>p && project(p,w,h))), faces=[];
  for(let y=0;y<terrain.height-1;y++) for(let x=0;x<terrain.width-1;x++) {
    const a=grid[y][x], b=grid[y][x+1], c=grid[y+1][x], d=grid[y+1][x+1];
    if(a&&b&&c&&d) {
      const avg=(rows[y][x]+rows[y][x+1]+rows[y+1][x]+rows[y+1][x+1])/4;
      const slope=(rows[y][x]-rows[y+1][x+1])*1.1;
      const v=Math.max(0,Math.min(1,(avg-terrain.minHeight)/(terrain.maxHeight-terrain.minHeight)));
      const shade=Math.max(-35,Math.min(35,slope));
      const stops=[[30,73,45],[42,110,55],[106,145,57],[196,147,61],[202,91,45]];
      const f=Math.min(3.999,v*4), i=Math.floor(f), a=f-i;
      const rgb=stops[i].map((n,j)=>Math.round(Math.max(0,Math.min(255,n*(1-a)+stops[i+1][j]*a+shade))));
      faces.push({a,b,c,d,depth:(a.depth+b.depth+c.depth+d.depth)/4,color:`rgb(${rgb.join(',')})`});
    }
  }
  faces.sort((a,b)=>a.depth-b.depth);
  for(const f of faces) {ctx.fillStyle=f.color;ctx.beginPath();ctx.moveTo(f.a.x,f.a.y);ctx.lineTo(f.b.x,f.b.y);ctx.lineTo(f.d.x,f.d.y);ctx.lineTo(f.c.x,f.c.y);ctx.closePath();ctx.fill();}
  }
  function pathLine(vertices, stroke, width) {
    ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();let drawing=false;
    for(const pt of vertices){if(!pt){drawing=false;continue;}const q=project(pt,w,h);if(!drawing){ctx.moveTo(q.x,q.y);drawing=true;}else ctx.lineTo(q.x,q.y);}ctx.stroke();
  }
  function polygon(vertices,color) {
    if(vertices.length<3)return;ctx.fillStyle=color;ctx.beginPath();vertices.forEach((v,i)=>{const q=project(v,w,h);if(i===0)ctx.moveTo(q.x,q.y);else ctx.lineTo(q.x,q.y);});ctx.closePath();ctx.fill();
  }
  if(!useImagery && $('layer-water').checked){
    for(const p of layers.water) polygon(p.vertices.filter(Boolean),'#397b80');
    for(const p of layers.waterways) pathLine(p.vertices,'#58a0a0',1.4);
  }
  if($('layer-roads').checked){
    for(const p of layers.roads){const major=['primary','secondary','trunk','motorway'].includes(p.kind);pathLine(p.vertices,major?'rgba(244,226,160,.85)':'rgba(226,232,206,.32)',major?1.7:0.7);}
  }
  const showPts=$('layer-points').checked;
  if(showPts) for(const p of visible){
    if(!p.ring) continue;const col=LEVELS[levelOf(p)].color, sel=p===selected;
    ctx.beginPath();p.ring.forEach((v,i)=>{const q=project(v,w,h);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);});ctx.closePath();
    ctx.fillStyle=rgba(col,sel?.24:.09);ctx.fill();ctx.setLineDash([4,3]);ctx.lineWidth=sel?1.6:1;ctx.strokeStyle=rgba(col,sel?.95:.5);ctx.stroke();ctx.setLineDash([]);
  }
  if($('layer-buildings').checked){
    const detail=zoom>=2.2, list=[];
    for(const b of layers.buildings){const q=project(b.center,w,h);if(q.x<-30||q.x>w+30||q.y<-30||q.y>h+30)continue;list.push({b,d:q.depth});}
    list.sort((a,b)=>a.d-b.d);
    bctx.clearRect(0,0,w,h);const hot=[];
    for(const {b} of list){if(impacted.has(b)){hot.push(b);continue;}drawBuilding(bctx,b,detail,'#7b8c78','#e9e5cc',false);}
    ctx.save();ctx.globalAlpha=.5;ctx.drawImage(bufCanvas,0,0,w,h);ctx.restore();
    for(const b of hot) drawBuilding(ctx,b,detail,'#8e3920','#ff9550',true);
  }
  drawContext(w,h);
  projectedPoints=[];
  if(showPts){
    const fl=[];
    for(const p of visible){if(!p.base)continue;const q=project(p.base,w,h);if(q.x<-40||q.x>w+40||q.y<-60||q.y>h+40)continue;fl.push({p,q});}
    fl.sort((a,b)=>a.q.depth-b.q.depth);
    for(const f of fl) if(f.p!==selected) drawFlag(f.p,f.q,false);
    const s=fl.find(f=>f.p===selected); if(s) drawFlag(s.p,s.q,true);
  }
  function drawBuilding(c,b,detail,wall,roof,hot){
    const poly=(vs,col)=>{c.fillStyle=col;c.beginPath();vs.forEach((v,i)=>{const q=project(v,w,h);i?c.lineTo(q.x,q.y):c.moveTo(q.x,q.y);});c.closePath();c.fill();};
    if(detail){const base=b.vertices,top=b.roof;for(let i=0;i<base.length-1;i++) poly([base[i],base[i+1],top[i+1],top[i]],wall);}
    poly(detail?b.roof:b.vertices,roof);
    if(hot){c.lineWidth=detail?.8:1.1;c.strokeStyle=roof;c.stroke();}
  }
  function drawFlag(p,q,sel){
    const col=LEVELS[levelOf(p)].color, H=sel?42:28, fw=sel?21:15, fh=sel?14:10, r=sel?28:18;
    ctx.save();ctx.translate(q.x,q.y);ctx.scale(1,.42);
    const g=ctx.createRadialGradient(0,0,0,0,0,r);g.addColorStop(0,rgba(col,.8));g.addColorStop(.35,rgba(col,.35));g.addColorStop(1,rgba(col,0));
    ctx.fillStyle=g;ctx.beginPath();ctx.arc(0,0,r,0,7);ctx.fill();ctx.restore();
    ctx.fillStyle='rgba(8,18,14,.6)';ctx.beginPath();ctx.ellipse(q.x,q.y,3.4,1.5,0,0,7);ctx.fill();
    const top=q.y-H;
    ctx.lineCap='round';ctx.strokeStyle='rgba(10,20,16,.55)';ctx.lineWidth=3.2;ctx.beginPath();ctx.moveTo(q.x,q.y);ctx.lineTo(q.x,top);ctx.stroke();
    ctx.strokeStyle='#f3f0e2';ctx.lineWidth=1.6;ctx.beginPath();ctx.moveTo(q.x,q.y);ctx.lineTo(q.x,top);ctx.stroke();
    const x0=q.x+.8,y0=top+1;
    ctx.beginPath();ctx.moveTo(x0,y0);ctx.bezierCurveTo(x0+fw*.35,y0-3,x0+fw*.65,y0+3,x0+fw,y0+1);ctx.lineTo(x0+fw,y0+fh+1);
    ctx.bezierCurveTo(x0+fw*.65,y0+fh+3,x0+fw*.35,y0+fh-3,x0,y0+fh);ctx.closePath();
    const fg=ctx.createLinearGradient(x0,y0,x0+fw,y0+fh);fg.addColorStop(0,shadeHex(col,1.18));fg.addColorStop(1,shadeHex(col,.75));
    ctx.fillStyle=fg;ctx.fill();ctx.lineWidth=sel?1.6:.8;ctx.strokeStyle=sel?'#ffe27a':'rgba(20,18,12,.5)';ctx.stroke();
    ctx.fillStyle=sel?'#ffe27a':'#fbf8ec';ctx.beginPath();ctx.arc(q.x,top,sel?2.7:1.9,0,7);ctx.fill();
    projectedPoints.push({p,x:q.x+fw*.4,y:top+fh*.5,fx:q.x,fy:q.y});
  }
}
const FILTER_IDS=['f-area','f-level','f-conf','f-houses','f-yagi','f-review'];
function filterValue(id){const el=$(id);return el.type==='checkbox'?el.checked:el.value;}
function sortPoints(list){
 const by=$('sort').value, name=p=>label(p).toLocaleLowerCase('vi');
 if(by==='name') return list.sort((a,b)=>name(a).localeCompare(name(b),'vi',{numeric:true}));
 if(by==='code') return list.sort((a,b)=>String(a.ma_vi_tri||'').localeCompare(String(b.ma_vi_tri||''),'vi',{numeric:true}));
 return list.sort((a,b)=>a.prio.rank-b.prio.rank);
}
function updateList() {
 if(!points.length) return;
 const query=$('search').value.trim().toLocaleLowerCase('vi'), status=$('status').value;
 const f=Object.fromEntries(FILTER_IDS.map(id=>[id,filterValue(id)]));
 visible=sortPoints(points.filter(p=>(!status||p.trang_thai===status)
   &&(!f['f-area']||areaOf(p)===f['f-area'])&&(!f['f-level']||levelOf(p)===f['f-level'])&&(!f['f-conf']||p.do_tin_cay_vi_tri===f['f-conf'])
   &&(!f['f-houses']||(p.nearBuildings||[]).length>0)&&(!f['f-yagi']||p.yagiNear>0)&&(!f['f-review']||p.co_cap_trung_can_ra_soat)
   &&[p.ten_diem,p.thon_ban,p.xa_cu,p.ma_vi_tri].some(v=>String(v||'').toLocaleLowerCase('vi').includes(query))));
 const nf=FILTER_IDS.filter(id=>f[id]).length;$('filter-count').hidden=!nf;$('filter-count').textContent=nf;
 $('visible-count').textContent=visible.length;
 impacted=new Set();for(const p of visible) for(const b of p.nearBuildings||[]) impacted.add(b);
 for(const k in LEVELS){const el=$('lv-'+k);if(el)el.textContent=visible.filter(p=>levelOf(p)===k).length;}
 $('point-list').innerHTML=visible.length ? visible.map(p=>{const L=LEVELS[levelOf(p)];return `<button class="point-item ${p===selected?'active':''}" data-index="${points.indexOf(p)}"><span class="point-score" style="--c:${L.color}" title="Điểm ưu tiên ${p.prio.score}/100 · hạng ${p.prio.rank}/${points.length}">${p.prio.score}</span><span class="point-info"><strong>${escapeHTML(label(p))}</strong><small>${escapeHTML(p.ma_vi_tri||'—')} · ${escapeHTML(areaOf(p))} · ${escapeHTML(p.trang_thai||'Chưa rõ')} · ${(p.nearBuildings||[]).length} nhà</small></span><span class="point-arrow">↗</span></button>`;}).join('') : '<div class="empty">Không tìm thấy vị trí phù hợp. Bấm “Đặt lại” để bỏ lọc.</div>';
 updateSummary();
 schedule();
}
function contextBlock(p){
 const stat=(n,t)=>`<div class="ctx-stat"><strong>${n}</strong><span>${t}</span></div>`;
 const pois=(p.poisNear||[]).slice(0,4).map(({o,d})=>`<li><i style="background:${POI_STYLE[o.group].c}">${POI_STYLE[o.group].g}</i>${escapeHTML(o.name||POI_KIND[o.kind]||o.kind)}<small>${Math.round(d)} m</small></li>`).join('');
 return `<div class="ctx"><div class="ctx-grid">${stat((p.nearBuildings||[]).length,`công trình trong ${IMPACT_RADIUS} m`)}${stat(p.yagiNear??'—','vết trượt Yagi trong 300 m')}${stat(p.yagiNearest!=null?Math.round(p.yagiNearest)+' m':'—','tới vết trượt gần nhất')}${stat(isFinite(p.faultNear)?(p.faultNear>=1000?(p.faultNear/1000).toFixed(1)+' km':Math.round(p.faultNear)+' m'):'—','tới đứt gãy gần nhất')}</div>`+
  (p.geo?`<div class="ctx-geo"><span>NỀN ĐỊA CHẤT</span><b>${escapeHTML(p.geo.group||'')}</b><small>${escapeHTML(p.geo.unit||'')}</small></div>`:'')+
  (pois?`<div class="ctx-poi"><span>CƠ SỞ THIẾT YẾU TRONG 500 M</span><ul>${pois}</ul></div>`:'')+`</div>`;
}
function row(name,value) {return value===null||value===undefined||value===''?'':`<div class="detail-row"><span>${name}</span><strong>${escapeHTML(value)}</strong></div>`;}
function priorityBlock(p){
 const L=LEVELS[levelOf(p)];
 return `<div class="prio"><div class="prio-head"><div class="prio-score" style="--c:${L.color}"><strong>${p.prio.score}</strong><span>/100</span></div><div><b style="color:${L.color}">Ưu tiên ${escapeHTML(L.name.toLowerCase())}</b><small>Hạng ${p.prio.rank}/${points.length} trong toàn bộ dữ liệu</small></div></div>`+
  `<ul class="prio-factors">${p.prio.factors.map(f=>`<li><span>${escapeHTML(f.k)}<small>${escapeHTML(f.t)}</small></span><i><em style="width:${f.max?Math.round(f.v/f.max*100):0}%"></em></i><b>${Math.round(f.v)}/${f.max}</b></li>`).join('')}</ul>`+
  `<p class="prio-note">Điểm tự tính để sắp thứ tự đi kiểm tra; không thay thế đánh giá của cơ quan chuyên môn.</p></div>`;
}
function detailActions(p){
 const pos=visible.indexOf(p), has=pos>=0;
 return `<div class="detail-actions"><button data-act="prev" ${has&&pos>0?'':'disabled'} title="Điểm trước trong danh sách">← Trước</button><button data-act="next" ${has&&pos<visible.length-1?'':'disabled'} title="Điểm sau trong danh sách">Sau →</button>`+
  `<button data-act="copy" title="Sao chép tọa độ WGS84">Sao chép tọa độ</button><a href="https://www.google.com/maps/search/?api=1&query=${(+p.lat_wgs84).toFixed(6)},${(+p.lon_wgs84).toFixed(6)}" target="_blank" rel="noopener">Google Maps ↗</a>`+
  `<button data-act="share" title="Sao chép đường link mở thẳng điểm này">Chép link</button><button data-act="print" title="In hoặc lưu PDF phiếu thông tin điểm này">In phiếu</button></div>`;
}
function selectPoint(p,fly=true) {
 selected=p;if(fly)flyTo(p);$('details').classList.add('open');document.body.classList.add('detail-open');
 if(p.ma_vi_tri&&location.hash!=='#'+encodeURIComponent(p.ma_vi_tri)) history.replaceState(null,'','#'+encodeURIComponent(p.ma_vi_tri));
 $('detail-content').innerHTML=`<div class="detail-kicker" style="color:${LEVELS[levelOf(p)].color}">● ƯU TIÊN ${escapeHTML(LEVELS[levelOf(p)].name.toUpperCase())} · ${escapeHTML((p.trang_thai||'Chưa rõ').toUpperCase())}</div><h3>${escapeHTML(label(p))}</h3>`+
 detailActions(p)+priorityBlock(p)+contextBlock(p)+row('MÃ VỊ TRÍ',p.ma_vi_tri)+row('ĐỊA DANH CŨ',p.xa_cu)+row('NHÓM VỊ TRÍ',p.nhom_vi_tri)+row('TỌA ĐỘ WGS84',`${(+p.lat_wgs84).toFixed(6)}, ${(+p.lon_wgs84).toFixed(6)}`)+row('ĐỘ CAO',p.cao_do_m!=null?`${p.cao_do_m} m`:null)+row('ĐỘ DỐC',p.do_doc_do!=null?`${p.do_doc_do}°`:null)+row('MƯA TRUNG BÌNH NĂM',p.mua_tb_nam_mm!=null?`${p.mua_tb_nam_mm} mm`:null)+row('NGUỒN DỮ LIỆU',p.nguon)+row('ĐỘ TIN CẬY VỊ TRÍ',p.do_tin_cay_vi_tri)+row('THỜI GIAN XẢY RA',p.thoi_gian_xay_ra)+row('KIỂU TRƯỢT',p.kieu_truot)+row('NGUY CƠ TRƯỢT TIẾP',p.nguy_co_truot_tiep)+row('THIỆT HẠI',p.thiet_hai)+row('MÔ TẢ',p.mo_ta)+ (p.co_cap_trung_can_ra_soat ? row('LƯU Ý','Có cặp trùng cần rà soát') : '');
 updateList();
}
$('point-list').addEventListener('click',e=>{const button=e.target.closest('[data-index]');if(button)selectPoint(points[Number(button.dataset.index)]);});
$('close-details').onclick=()=>{selected=null;$('details').classList.remove('open');document.body.classList.remove('detail-open');if(location.hash)history.replaceState(null,'',location.pathname+location.search);updateList();};
$('search').addEventListener('input',updateList);$('status').addEventListener('change',updateList);$('sort').addEventListener('change',updateList);
for(const id of FILTER_IDS) $(id).addEventListener('change',updateList);
$('reset-filter').onclick=()=>{$('search').value='';$('status').value='';for(const id of FILTER_IDS){const el=$(id);if(el.type==='checkbox')el.checked=false;else el.value='';}updateList();};
$('detail-content').addEventListener('click',e=>{
 const b=e.target.closest('button[data-act]');if(!b||!selected)return;const act=b.dataset.act,pos=visible.indexOf(selected);
 if(act==='prev'&&pos>0) selectPoint(visible[pos-1]);
 else if(act==='next'&&pos>=0&&pos<visible.length-1) selectPoint(visible[pos+1]);
 else if(act==='copy') copyText(`${(+selected.lat_wgs84).toFixed(6)}, ${(+selected.lon_wgs84).toFixed(6)}`,b);
 else if(act==='share') copyText(location.href,b);
 else if(act==='print') printPoint(selected);
});
const MIN_ZOOM=.6, MAX_ZOOM=16;
function changeZoom(factor,x=canvas.clientWidth/2,y=canvas.clientHeight/2) {
  if(!fit) return;
  const w=canvas.clientWidth,h=canvas.clientHeight,v=view(w,h),next=Math.max(MIN_ZOOM,Math.min(MAX_ZOOM,zoom*factor));
  const ux=(x-v.ox)/v.s, uy=(y-v.oy)/v.s; zoom=next; const s2=baseScale(w,h)*zoom;
  panX=x-w/2+fit.cx*s2-ux*s2; panY=y-h/2-18+fit.cy*s2-uy*s2; clampPan();
  $('zoom-level').textContent=zoom.toFixed(1)+'×';schedule();
}
// ---- xoay / nghiêng sa bàn ----
const DEFAULT_ANGLE=-.45, DEFAULT_TILT=.83, MIN_TILT=.28, MAX_TILT=1.48;
let camAnim=0;
function setCamera(a,t){angle=a;tilt=Math.max(MIN_TILT,Math.min(MAX_TILT,t));computeFit();clampPan();updateCompass();schedule();}
function animateCamera(a,t,dur=320){
  if(!fit) return;cancelAnimationFrame(camAnim);
  const a0=angle,t0=tilt,start=performance.now(),t1=Math.max(MIN_TILT,Math.min(MAX_TILT,t));
  const step=now=>{const k=Math.min(1,(now-start)/dur),e=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2;
    setCamera(a0+(a-a0)*e,t0+(t1-t0)*e);if(k<1)camAnim=requestAnimationFrame(step);};
  camAnim=requestAnimationFrame(step);
}
function updateCompass(){const n=$('compass-needle');if(n)n.style.transform=`rotate(${angle*180/Math.PI}deg)`;
  const t=$('tilt-level');if(t)t.textContent=Math.round(tilt*180/Math.PI)+'°';}
const ROT_STEP=Math.PI/8, TILT_STEP=.15;
$('rotate-left').onclick=()=>animateCamera(angle-ROT_STEP,tilt);
$('rotate-right').onclick=()=>animateCamera(angle+ROT_STEP,tilt);
$('tilt-up').onclick=()=>animateCamera(angle,tilt+TILT_STEP);
$('tilt-down').onclick=()=>animateCamera(angle,tilt-TILT_STEP);
$('compass').onclick=()=>{const k=Math.round((angle)/(2*Math.PI));animateCamera(k*2*Math.PI,tilt);};
$('zoom-in').onclick=()=>changeZoom(1.35);
$('zoom-out').onclick=()=>changeZoom(1/1.35);
$('reset-view').onclick=()=>{zoom=1;panX=panY=0;$('zoom-level').textContent='1.0×';const k=Math.round((angle-DEFAULT_ANGLE)/(2*Math.PI));animateCamera(DEFAULT_ANGLE+k*2*Math.PI,DEFAULT_TILT,450);};
canvas.addEventListener('contextmenu',e=>e.preventDefault());
canvas.addEventListener('pointerdown',e=>{if(e.button!==0&&e.button!==2)return;dragging=true;moved=false;dragPan=e.button===2||e.shiftKey;cancelAnimationFrame(camAnim);lastX=startX=e.clientX;lastY=startY=e.clientY;canvas.setPointerCapture(e.pointerId);});
canvas.addEventListener('pointermove',e=>{if(!dragging)return;if(Math.hypot(e.clientX-startX,e.clientY-startY)>3)moved=true;
  const dx=e.clientX-lastX,dy=e.clientY-lastY;lastX=e.clientX;lastY=e.clientY;if(!moved)return;
  if(dragPan){if(zoom>1){panX+=dx;panY+=dy;clampPan();schedule();}}
  else{hideTip&&hideTip();setCamera(angle+dx*.0065,tilt+dy*.005);}
  canvas.style.cursor='grabbing';});
canvas.addEventListener('pointerup',e=>{if(!dragging)return;dragging=false;if(!moved&&e.button===0&&!dragPan){const r=canvas.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;let closest=null,dist=16;for(let i=projectedPoints.length-1;i>=0;i--){const q=projectedPoints[i];const d=Math.min(Math.hypot(q.x-x,q.y-y),Math.hypot(q.fx-x,q.fy-y)+4);if(d<dist){dist=d;closest=q.p;}}if(closest)selectPoint(closest);}});
canvas.addEventListener('pointercancel',()=>dragging=false);
canvas.addEventListener('wheel',e=>{e.preventDefault();const rect=canvas.getBoundingClientRect();changeZoom(Math.exp(-e.deltaY*.001),e.clientX-rect.left,e.clientY-rect.top);},{passive:false});
window.addEventListener('resize',resize);
for(const id of ['layer-roads','layer-buildings','layer-water','layer-points']) $(id).addEventListener('change',schedule);
fetch('/assets/data.json').then(r=>{if(!r.ok)throw new Error(`HTTP ${r.status}`);return r.json();}).then(data=>{
 terrain=data.terrain;layers=data.layers;points=data.points;const vals=terrain.heights.flat().filter(v=>v!=null);terrain.minHeight=Math.min(...vals);terrain.maxHeight=Math.max(...vals);
 $('elevation-min').textContent=Math.round(terrain.minHeight)+' m';$('elevation-max').textContent=Math.round(terrain.maxHeight)+' m';
 for(const key of ['roads','waterways','water','buildings','railways']) for(const item of layers[key]||[]) item.vertices=item.coords.map(p=>p&&p[2]!=null?world(p[0],p[1],p[2]):null);
 terrain.worldGrid=terrain.heights.map((row,y)=>row.map((height,x)=>height==null?null:world(terrain.west+(terrain.east-terrain.west)*x/(terrain.width-1),terrain.north-(terrain.north-terrain.south)*y/(terrain.height-1),height)));
 try { terrainRenderer=window.createTerrainRenderer($('terrain-gl'),terrain,world,schedule,layers); } catch (e) { $('imagery-status').textContent='Không thể khởi tạo ảnh vệ tinh; đang dùng bản đồ địa hình.'; console.error(e); }
 computeFit();updateCompass();
 points.forEach(p=>{p.mapHeight=terrainHeight(p.lon_wgs84,p.lat_wgs84);});
 const mLat=110540, mLon=lat=>111320*Math.cos(lat*Math.PI/180);
 for(const b of layers.buildings){const c=b.coords.filter(Boolean);b.lon=c.reduce((s,q)=>s+q[0],0)/c.length;b.lat=c.reduce((s,q)=>s+q[1],0)/c.length;const hh=c.reduce((s,q)=>s+q[2],0)/c.length;b.center=world(b.lon,b.lat,hh);b.roof=b.vertices.map(v=>[v[0],v[1]+.0022,v[2]]);}
 points.forEach(p=>{
   p.nearBuildings=[];const kx=mLon(p.lat_wgs84);
   for(const b of layers.buildings){const dx=(b.lon-p.lon_wgs84)*kx,dy=(b.lat-p.lat_wgs84)*mLat;if(dx*dx+dy*dy<=IMPACT_RADIUS*IMPACT_RADIUS)p.nearBuildings.push(b);}
   if(p.mapHeight==null) return;
   p.base=world(p.lon_wgs84,p.lat_wgs84,p.mapHeight);p.ring=[];
   for(let i=0;i<48;i++){const a=i/48*Math.PI*2,lon=p.lon_wgs84+Math.cos(a)*IMPACT_RADIUS/kx,lat=p.lat_wgs84+Math.sin(a)*IMPACT_RADIUS/mLat;p.ring.push(world(lon,lat,terrainHeight(lon,lat)??p.mapHeight));}
 });
 $('total').textContent=points.length;$('risk-total').textContent=points.filter(p=>p.trang_thai==='Nguy cơ').length;$('occurred-total').textContent=points.filter(p=>p.trang_thai==='Đã xảy ra').length;
 prepareContext();computePriority();
 const areas=[...new Set(points.map(areaOf))].sort((a,b)=>a.localeCompare(b,'vi'));
 $('f-area').insertAdjacentHTML('beforeend',areas.map(a=>`<option value="${escapeHTML(a)}">${escapeHTML(a)} (${points.filter(p=>areaOf(p)===a).length})</option>`).join(''));
 $('loading').hidden=true;updateList();resize();syncOverlays();setMode('satellite');
 openFromHash();
}).catch(err=>{$('loading').textContent='Không thể tải dữ liệu. Vui lòng kiểm tra máy chủ và tải lại trang.';console.error(err);});

// Header list dropdown toggle
(()=>{const t=$('list-toggle'),p=$('list-panel'),ft=$('filter-toggle'),fp=$('filter-panel');
const set=o=>{p.hidden=!o;t.setAttribute('aria-expanded',String(o));if(o)setF(false);};
const setF=o=>{fp.hidden=!o;ft.setAttribute('aria-expanded',String(o));if(o)set(false);};
t.addEventListener('click',e=>{e.stopPropagation();set(p.hidden);});
ft.addEventListener('click',e=>{e.stopPropagation();setF(fp.hidden);});
$('search').addEventListener('focus',()=>set(true));
$('status').addEventListener('change',()=>set(true));
document.addEventListener('click',e=>{if(!e.target.closest('.list-dropdown')&&!e.target.closest('#search')&&!e.target.closest('#status'))set(false);if(!e.target.closest('.filter-dropdown'))setF(false);});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){set(false);setF(false);}});})();

// ================= Context layers, hover tooltip, fly-to, base modes =================
const POI_STYLE={y_te:{c:'#e2574c',g:'+',n:'Y tế'},giao_duc:{c:'#4b8fe0',g:'T',n:'Giáo dục'},hanh_chinh:{c:'#8a6ae0',g:'★',n:'Cơ quan, an ninh'},cong_cong:{c:'#3aa39a',g:'●',n:'Công trình công cộng'}};
const POI_KIND={hospital:'Bệnh viện',clinic:'Phòng khám',pharmacy:'Nhà thuốc',school:'Trường học',college:'Trường cao đẳng',kindergarten:'Trường mầm non',university:'Trường đại học',police:'Công an',townhall:'Trụ sở UBND',community_centre:'Nhà văn hóa',fire_station:'PCCC',stadium:'Sân vận động',museum:'Bảo tàng',library:'Thư viện',mall:'Trung tâm thương mại',supermarket:'Siêu thị',marketplace:'Chợ'};
let projectedPois=[], projectedYagi=[], hoverKey=null;
// ---- Mô hình 3D thu nhỏ cho cơ sở thiết yếu (bệnh viện, trường, cơ quan, công trình công cộng) ----
// Mỗi mô hình gồm các khối lồi (hộp, mái dốc, lăng trụ) ở hệ toạ độ cục bộ, xoay theo sa bàn.
const POI_LIGHT=(()=>{const v=[-.45,.8,-.4],l=Math.hypot(...v);return v.map(a=>a/l);})();
function shadeCol(hex,k){return shadeHex(hex,k);}
function mBox(x0,x1,y0,y1,z0,z1,col,top){const P=[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1],[x0,y1,z0],[x1,y1,z0],[x1,y1,z1],[x0,y1,z1]];
  return {f:[[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7],[4,5,6,7]].map((ix,k)=>({p:ix.map(i=>P[i]),c:k===4&&top?top:col})),c:[(x0+x1)/2,(y0+y1)/2,(z0+z1)/2]};}
function mGable(x0,x1,z0,z1,y0,y1,col,wall,alongZ){ // mái dốc hai mái; sống mái theo trục x (hoặc z)
  let P,f;
  if(!alongZ){const zm=(z0+z1)/2;P=[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1],[x0,y1,zm],[x1,y1,zm]];
    f=[{p:[P[0],P[1],P[5],P[4]],c:col},{p:[P[3],P[2],P[5],P[4]],c:col},{p:[P[0],P[3],P[4]],c:wall},{p:[P[1],P[2],P[5]],c:wall}];}
  else{const xm=(x0+x1)/2;P=[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1],[xm,y1,z0],[xm,y1,z1]];
    f=[{p:[P[0],P[3],P[5],P[4]],c:col},{p:[P[1],P[2],P[5],P[4]],c:col},{p:[P[0],P[1],P[4]],c:wall},{p:[P[3],P[2],P[5]],c:wall}];}
  return {f,c:[(x0+x1)/2,(y0+y1)/2,(z0+z1)/2]};}
function mHip(x0,x1,z0,z1,y0,y1,col){const xm=(x0+x1)/2,zm=(z0+z1)/2,T=[xm,y1,zm],A=[x0,y0,z0],B=[x1,y0,z0],C=[x1,y0,z1],D=[x0,y0,z1];
  return {f:[[A,B,T],[B,C,T],[C,D,T],[D,A,T]].map(p=>({p,c:col})),c:[xm,(y0+y1)/2,zm]};}
function mRing(rx,rz,ri,y0,y1,n,col,inner){ // khán đài sân vận động: vành dốc từ trong ra ngoài
  const parts=[];for(let i=0;i<n;i++){const a0=i/n*Math.PI*2,a1=(i+1)/n*Math.PI*2;
    const o0=[Math.cos(a0)*rx,y1,Math.sin(a0)*rz],o1=[Math.cos(a1)*rx,y1,Math.sin(a1)*rz],i0=[Math.cos(a0)*rx*ri,y0,Math.sin(a0)*rz*ri],i1=[Math.cos(a1)*rx*ri,y0,Math.sin(a1)*rz*ri];
    const g0=[o0[0],0,o0[2]],g1=[o1[0],0,o1[2]];
    parts.push({f:[{p:[i0,i1,o1,o0],c:col,up:true},{p:[g0,g1,o1,o0],c:inner,out:true}],c:[(o0[0]+o1[0])/2*.9,y1/2,(o0[2]+o1[2])/2*.9]});}
  return parts;}
function mFlat(pts,y,col){return {f:[{p:pts.map(([x,z])=>[x,y,z]),c:col,up:true}],c:[0,y,0]};}
const WALL='#efeadb', WALL2='#e4dcc4', ROOF_RED='#b4503a', ROOF_DARK='#7c3a2c', GLASS='#6f9fb3';
function poiParts(o){
  const k=o.kind, P=[];let flag=null, sign=null;
  if(k==='hospital'){
    P.push(mBox(-1.1,1.1,0,.75,-.55,.55,WALL,'#f7f5ee'));                 // khối chính
    P.push(mBox(-.45,.45,.75,1.45,-.4,.4,WALL,'#f7f5ee'));                // tháp giữa
    P.push(mBox(-.12,.12,1.45,1.52,-.34,.34,'#e03a30'),mBox(-.34,.34,1.45,1.52,-.12,.12,'#e03a30')); // chữ thập đỏ
    P.push(mBox(-.95,-.55,.12,.6,.55,.57,GLASS),mBox(.55,.95,.12,.6,.55,.57,GLASS));
  } else if(k==='clinic'||k==='pharmacy'){
    P.push(mBox(-.55,.55,0,.6,-.45,.45,WALL,'#f7f5ee'));
    P.push(mBox(-.09,.09,.6,.66,-.27,.27,'#e03a30'),mBox(-.27,.27,.6,.66,-.09,.09,'#e03a30'));
  } else if(k==='school'||k==='college'||k==='kindergarten'||k==='university'){
    const big=k!=='kindergarten'&&k!=='school'?1.15:1, Y='#f0cf6e';
    P.push(mBox(-1.2*big,1.2*big,0,.62,-.6,-.15,Y),mGable(-1.2*big,1.2*big,-.68,-.07,.62,.92,ROOF_RED,Y));   // dãy nhà chính
    P.push(mBox(-1.2*big,-.78*big,0,.62,-.15,.6,Y),mGable(-1.27*big,-.71*big,-.15,.6,.62,.9,ROOF_RED,Y,true)); // hai dãy bên (chữ U)
    P.push(mBox(.78*big,1.2*big,0,.62,-.15,.6,Y),mGable(.71*big,1.27*big,-.15,.6,.62,.9,ROOF_RED,Y,true));
    P.push(mFlat([[-.75*big,-.12],[.75*big,-.12],[.75*big,.6],[-.75*big,.6]],.01,'#c9b98f'));                 // sân trường
    flag={at:[0,0,.3],h:1.5,star:true};
  } else if(k==='police'||k==='townhall'||k==='fire_station'){
    const W=k==='police'?'#e8c95a':'#efe5c9', R=k==='police'?'#9b3a2b':'#8a4a32';
    P.push(mBox(-1.15,1.15,0,.14,-.75,.8,'#b9b3a3','#cfc8b6'));            // bệ
    P.push(mBox(-1,1,.14,.95,-.65,.25,W));                                   // khối chính
    P.push(mHip(-1.08,1.08,-.73,.33,.95,1.25,R));                             // mái
    for(const x of [-.45,-.15,.15,.45]) P.push(mBox(x-.05,x+.05,.14,.82,.48,.58,'#f8f4ea'));   // hàng cột
    P.push(mBox(-.6,.6,.82,.92,.25,.66,'#f3ecd8'),mGable(-.62,.62,.25,.68,.92,1.12,R,'#f3ecd8',true)); // sảnh + trán tường
    flag={at:[0,1.25,-.2],h:.9,star:true};
  } else if(k==='community_centre'){
    P.push(mBox(-.7,.7,0,.5,-.5,.5,'#eadcb8'),mGable(-.78,.78,-.58,.58,.5,.95,ROOF_RED,'#eadcb8'));
    flag={at:[.95,0,.55],h:1.2,star:true};
  } else if(k==='stadium'){
    P.push(mFlat(Array.from({length:24},(_,i)=>[Math.cos(i/24*6.283)*1.45,Math.sin(i/24*6.283)*.95]),.005,'#8f8a7c'));
    P.push(mFlat([[-.75,-.42],[.75,-.42],[.75,.42],[-.75,.42]],.02,'#4f9a4a'));
    P.push(...mRing(1.45,.95,.72,.03,.42,24,'#c7c2b4','#9a958a'));
  } else if(k==='museum'){
    P.push(mBox(-1,1,0,.15,-.7,.7,'#bdb6a4','#d2cbb8'),mBox(-.85,.85,.15,.85,-.55,.55,'#e6dcc2'));
    for(const x of [-.6,-.3,0,.3,.6]) P.push(mBox(x-.05,x+.05,.15,.8,.55,.63,'#f6f1e4'));
    P.push(mBox(-.85,.85,.8,.9,-.55,.66,'#efe7d2'),mGable(-.87,.87,-.57,.68,.9,1.2,'#5d7f7a','#efe7d2'));
  } else if(k==='library'){
    P.push(mBox(-.9,.9,0,.85,-.55,.55,'#d9c7a3'),mBox(-.9,.9,.2,.65,.55,.57,GLASS),mHip(-.98,.98,-.63,.63,.85,1.15,'#55705e'));
  } else if(k==='mall'||k==='supermarket'){
    const c=k==='mall'?'#c8242f':'#2f8f3a';
    P.push(mBox(-1.3,1.3,0,.7,-.8,.8,'#e4e2dc','#d2d0c8'),mBox(-1.3,1.3,.1,.55,.8,.82,GLASS));
    P.push(mBox(-1.31,1.31,.7,.82,-.81,.83,c));
    if(k==='mall') P.push(mBox(-.4,.4,.82,1.3,-.3,.3,'#e4e2dc','#d2d0c8'));
  } else { // công trình khác
    P.push(mBox(-.6,.6,0,.6,-.45,.45,WALL2),mGable(-.66,.66,-.5,.5,.6,.9,ROOF_RED,WALL2));
  }
  return {parts:P,flag};
}
function drawPoiModel(o,S,w,h){
  const ca=Math.cos(angle),sa=Math.sin(angle),V=[sa*Math.cos(tilt),Math.sin(tilt),ca*Math.cos(tilt)], B=o.base;
  const W=p=>project([B[0]+p[0]*S,B[1]+p[1]*S,B[2]+p[2]*S],w,h);
  const {parts,flag}=o._model||(o._model=poiParts(o)), st=POI_STYLE[o.group]||{c:'#888'};
  let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
  // bóng đổ mềm dưới mô hình
  const g=W([0,0,0]);ctx.save();ctx.fillStyle='rgba(0,0,0,.28)';ctx.beginPath();ctx.ellipse(g.x+S*VIEW.s*.25,g.y+S*VIEW.s*.12,S*VIEW.s*1.45,S*VIEW.s*1.0*Math.sin(tilt)+2,0,0,7);ctx.fill();ctx.restore();
  // vòng màu nhóm dưới chân (để nhận diện nhóm cơ sở)
  ctx.save();ctx.strokeStyle=st.c;ctx.lineWidth=2;ctx.globalAlpha=.9;ctx.beginPath();
  for(let i=0;i<=28;i++){const a=i/28*6.283,q=W([Math.cos(a)*1.55,0,Math.sin(a)*1.1]);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);}ctx.stroke();ctx.restore();
  const items=parts.map(pt=>({pt,d:W(pt.c).depth})).sort((a,b)=>a.d-b.d);
  ctx.save();ctx.lineJoin='round';ctx.lineWidth=.6;ctx.strokeStyle='rgba(30,30,25,.35)';
  for(const {pt} of items){
    const fs=[];
    for(const f of pt.f){
      const a=f.p[0],b=f.p[1],c=f.p[2];let n=[(b[1]-a[1])*(c[2]-a[2])-(b[2]-a[2])*(c[1]-a[1]),(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2]),(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])];
      const L=Math.hypot(...n)||1;n=n.map(v=>v/L);
      const fc=f.p.reduce((s,p)=>[s[0]+p[0],s[1]+p[1],s[2]+p[2]],[0,0,0]).map(v=>v/f.p.length);
      let out=[fc[0]-pt.c[0],fc[1]-pt.c[1],fc[2]-pt.c[2]];if(f.up)out=[0,1,0];
      if(n[0]*out[0]+n[1]*out[1]+n[2]*out[2]<0)n=n.map(v=>-v);
      if(n[0]*V[0]+n[1]*V[1]+n[2]*V[2]<=0.001)continue;   // bỏ mặt quay lưng
      const qs=f.p.map(W);fs.push({qs,d:qs.reduce((s,q)=>s+q.depth,0)/qs.length,k:.62+.5*Math.max(0,n[0]*POI_LIGHT[0]+n[1]*POI_LIGHT[1]+n[2]*POI_LIGHT[2]),c:f.c});
    }
    fs.sort((a,b)=>a.d-b.d);
    for(const f of fs){ctx.fillStyle=shadeCol(f.c,f.k);ctx.beginPath();f.qs.forEach((q,i)=>{i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);if(q.x<x0)x0=q.x;if(q.x>x1)x1=q.x;if(q.y<y0)y0=q.y;if(q.y>y1)y1=q.y;});ctx.closePath();ctx.fill();ctx.stroke();}
  }
  if(flag){ // cột cờ + lá cờ đỏ sao vàng
    const b=W(flag.at),t=W([flag.at[0],flag.at[1]+flag.h,flag.at[2]]),fw=Math.max(4,S*VIEW.s*.42),fh=fw*.66;
    ctx.strokeStyle='#d8d8d0';ctx.lineWidth=Math.max(1,S*VIEW.s*.04);ctx.beginPath();ctx.moveTo(b.x,b.y);ctx.lineTo(t.x,t.y);ctx.stroke();
    ctx.fillStyle='#da251d';ctx.fillRect(t.x,t.y,fw,fh);
    if(flag.star&&fw>=7){ctx.fillStyle='#ffde00';ctx.beginPath();const cx=t.x+fw/2,cy=t.y+fh/2,R=fh*.32;for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,r=i%2?R*.42:R;ctx.lineTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r);}ctx.closePath();ctx.fill();}
    if(t.y<y0)y0=t.y;if(t.x+fw>x1)x1=t.x+fw;
  }
  ctx.restore();
  if(x0>x1){x0=x1=g.x;y0=y1=g.y;}
  return {cx:(x0+x1)/2,cy:(y0+y1)/2,top:y0,rad:Math.max(x1-x0,y1-y0)/2};
}

const mLatK=110540, mLonK=lat=>111320*Math.cos(lat*Math.PI/180);
const distM=(lon1,lat1,lon2,lat2)=>Math.hypot((lon2-lon1)*mLonK(lat1),(lat2-lat1)*mLatK);
function pointInRings(lon,lat,rings){let inside=false;for(const r of rings){for(let i=0,j=r.length-1;i<r.length;j=i++){const [xi,yi]=r[i],[xj,yj]=r[j];if(((yi>lat)!==(yj>lat))&&(lon<(xj-xi)*(lat-yi)/(yj-yi)+xi))inside=!inside;}}return inside;}
function prepareContext(){
  for(const k of ['places','pois']) for(const o of layers[k]||[]) o.base=world(o.lon,o.lat,o.h??terrainHeight(o.lon,o.lat)??terrain.minHeight);
  for(const y of layers.yagi||[]) {const h=terrainHeight(y.lon,y.lat);y.base=h==null?null:world(y.lon,y.lat,h);}
  for(const p of points){
    const lon=p.lon_wgs84,lat=p.lat_wgs84;
    const g=(layers.geology||[]).find(g=>pointInRings(lon,lat,g.rings)); p.geo=g||null;
    const ys=(layers.yagi||[]).map(y=>({y,d:distM(lon,lat,y.lon,y.lat)})).sort((a,b)=>a.d-b.d);
    p.yagiNear=ys.filter(o=>o.d<=300).length; p.yagiNearest=ys[0]?ys[0].d:null;
    p.poisNear=(layers.pois||[]).map(o=>({o,d:distM(lon,lat,o.lon,o.lat)})).filter(o=>o.d<=500).sort((a,b)=>a.d-b.d);
    p.faultNear=Math.min(Infinity,...(layers.faults||[]).flatMap(f=>f.coords.map(c=>distM(lon,lat,c[0],c[1]))));
  }
  $('n-yagi').textContent=(layers.yagi||[]).length;$('n-faults').textContent=(layers.faults||[]).length;$('n-points').textContent=points.length;
}
function drawContext(w,h){
  if($('layer-roads').checked) for(const r of layers.railways||[]){
    pathLineCtx(r.vertices,'rgba(25,25,25,.85)',3.4,[]);pathLineCtx(r.vertices,'#f4f1e6',1.6,[5,5]);
  }
  projectedYagi=[];
  if($('layer-yagi').checked) for(const y of layers.yagi||[]){if(!y.base)continue;const q=project(y.base,w,h);if(q.x>-10&&q.x<w+10&&q.y>-10&&q.y<h+10)projectedYagi.push({y,x:q.x,y0:q.y});}
  projectedPois=[];
  if(!$('layer-places').checked) return;
  const showPoi=true, taken=[];
  function placeLabel(t,x,y,size){ctx.font=`600 ${size}px "Times New Roman",Times,serif`;const tw=ctx.measureText(t).width+6,r={x0:x-tw/2,x1:x+tw/2,y0:y-size,y1:y+size*.6};
    if(taken.some(o=>r.x0<o.x1&&r.x1>o.x0&&r.y0<o.y1&&r.y1>o.y0))return;taken.push(r);label(t,x,y,size,'#fff',false);}
  if(showPoi){
    const ms=[];
    for(const o of layers.pois||[]){const q=project(o.base,w,h);if(q.x<-60||q.x>w+60||q.y<-80||q.y>h+40)continue;ms.push({o,q});}
    ms.sort((a,b)=>a.q.depth-b.q.depth);
    // Kích thước gốc: 12–34 px trên màn hình, tối đa ~30 m ngoài thực địa (0.0035 đơn vị thế giới).
    const S=Math.max(12/VIEW.s,Math.min(.0035,34/VIEW.s));
    // Chống chồng lấn: mỗi mô hình co lại theo khoảng cách màn hình tới cơ sở gần nhất
    // (bán kính vòng chân ≈ 1.55·S, giữ tổng hai bán kính < khoảng cách, tối thiểu 5 px).
    for(const m of ms){let dmin=1e9;for(const n of ms) if(n!==m){const d=Math.hypot(n.q.x-m.q.x,(n.q.y-m.q.y)/Math.max(.35,Math.sin(tilt)));if(d<dmin)dmin=d;}
      m.S=Math.max(5/VIEW.s,Math.min(S,.3*dmin/VIEW.s));}
    for(const {o,q,S:Si} of ms){
      const r=drawPoiModel(o,Si,w,h);
      if(zoom>=3.5&&o.name) placeLabel(o.name,r.cx,r.top-9,10);
      projectedPois.push({o,x:r.cx,y:r.cy,r:Math.max(10,r.rad)});
    }
  }
  for(const pl of layers.places||[]){const q=project(pl.base,w,h);if(q.x<-80||q.x>w+80||q.y<-20||q.y>h+20)continue;
    const big=pl.kind==='city';label((big?'':'')+pl.name.toUpperCase(),q.x,q.y,big?13:11,big?'#fff7dc':'#eef3e6',true);}
  function label(t,x,y,size,col,spaced){ctx.font=`${spaced?700:600} ${size}px "Times New Roman",Times,serif`;ctx.textAlign='center';ctx.textBaseline='middle';
    if(spaced&&'letterSpacing' in ctx)ctx.letterSpacing='2px';ctx.lineWidth=3.5;ctx.strokeStyle='rgba(10,22,18,.85)';ctx.lineJoin='round';ctx.strokeText(t,x,y);ctx.fillStyle=col;ctx.fillText(t,x,y);if('letterSpacing' in ctx)ctx.letterSpacing='0px';}
  function pathLineCtx(vs,stroke,width,dash){ctx.save();ctx.setLineDash(dash);ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.lineJoin='round';ctx.lineCap='butt';ctx.beginPath();let on=false;for(const pt of vs){if(!pt){on=false;continue;}const q=project(pt,w,h);on?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);on=true;}ctx.stroke();ctx.restore();}
}
// ---- hover tooltip ----
const tip=$('tip');
function showTip(html,x,y){tip.innerHTML=html;tip.hidden=false;const r=canvas.getBoundingClientRect(),tw=tip.offsetWidth,th=tip.offsetHeight;
  let X=x+16,Y=y-th-10;if(X+tw>r.width-8)X=x-tw-16;if(Y<8)Y=y+18;tip.style.left=X+'px';tip.style.top=Y+'px';}
function hideTip(){tip.hidden=true;hoverKey=null;canvas.style.cursor='default';}
canvas.addEventListener('pointerleave',hideTip);
canvas.addEventListener('pointermove',e=>{
  if(dragging) return;const r=canvas.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
  let best=null,bd=16;
  for(let i=projectedPoints.length-1;i>=0;i--){const q=projectedPoints[i];const d=Math.min(Math.hypot(q.x-x,q.y-y),Math.hypot(q.fx-x,q.fy-y)+4);if(d<bd){bd=d;best={t:'pt',v:q.p};}}
  if(!best) for(const q of projectedPois){const d=Math.hypot(q.x-x,q.y-y);if(d<(q.r||10)&&d<bd){bd=d;best={t:'poi',v:q.o};}}
  if(!best) for(const q of projectedYagi){const d=Math.hypot(q.x-x,q.y0-y);if(d<Math.max(8,zoom*3)&&d<bd){bd=d;best={t:'yagi',v:q.y};}}
  if(!best){hideTip();return;}
  canvas.style.cursor=best.t==='pt'?'pointer':'default';
  const v=best.v;let html='';
  if(best.t==='pt'){const L=LEVELS[levelOf(v)];html=`<div class="tip-k" style="color:${L.color}">● Ưu tiên ${L.name.toLowerCase()} · ${v.prio.score}/100</div><b>${escapeHTML(label(v))}</b><span>${escapeHTML(v.ma_vi_tri||'')} · ${escapeHTML(v.trang_thai||'')}</span><span>${(v.nearBuildings||[]).length} công trình trong ${IMPACT_RADIUS} m${v.yagiNear?` · ${v.yagiNear} vết trượt Yagi trong 300 m`:''}</span><em>Bấm để xem chi tiết</em>`;}
  else if(best.t==='poi'){const st=POI_STYLE[v.group];html=`<div class="tip-k" style="color:${st.c}">● ${st.n}</div><b>${escapeHTML(v.name||POI_KIND[v.kind]||v.kind)}</b><span>${escapeHTML(POI_KIND[v.kind]||v.kind)}</span>`;}
  else {html=`<div class="tip-k" style="color:#ff8a5c">● Vết trượt sau bão Yagi</div><b>${Math.round(v.area).toLocaleString('vi-VN')} m²</b><span>Phát sinh ${escapeHTML(v.day||'—')} · độ dốc ${v.slope??'—'}°</span><span>Mưa lớn nhất: ${v.r24} mm/24h · ${v.r72} mm/72h</span><span>Độ tin cậy nhận dạng: ${escapeHTML(v.conf||'—')}</span>`;}
  showTip(html,x,y);
});
// ---- fly to a point (zoom only; keeps the model centred on it) ----
let flight=0;
function flyTo(p,target=Math.max(zoom,3.2)){
  if(!p.base||!fit) return;cancelAnimationFrame(flight);
  const w=canvas.clientWidth,h=canvas.clientHeight,ca=Math.cos(angle),sa=Math.sin(angle);
  const X=p.base[0]*ca-p.base[2]*sa,Z=p.base[0]*sa+p.base[2]*ca,Y=Z*Math.sin(tilt)-p.base[1]*Math.cos(tilt);
  const z0=zoom,px0=panX,py0=panY,t0=performance.now(),dur=750;
  const s1=baseScale(w,h)*target, tx=-(X-fit.cx)*s1, ty=-18-(Y-fit.cy)*s1+h*.06;
  const step=now=>{const k=Math.min(1,(now-t0)/dur),e=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2;
    zoom=z0+(target-z0)*e;panX=px0+(tx-px0)*e;panY=py0+(ty-py0)*e;clampPan();$('zoom-level').textContent=zoom.toFixed(1)+'×';render();
    if(k<1)flight=requestAnimationFrame(step);};
  flight=requestAnimationFrame(step);
}
// ---- base mode + legends ----
function setMode(mode){
  for(const b of document.querySelectorAll('#base-mode button')){const on=b.dataset.mode===mode;b.classList.toggle('on',on);b.setAttribute('aria-checked',String(on));}
  terrainRenderer&&terrainRenderer.setOptions({mode});
  const ml=$('mode-legend'),sl=$('scale-label');
  if(mode==='slope'&&terrainRenderer){const names=['< 8°','8–15°','15–25°','25–35°','> 35°'];
    ml.innerHTML='<div class="ml-title">ĐỘ DỐC ĐỊA HÌNH</div>'+terrainRenderer.SLOPE_CLASSES.map((c,i)=>`<span><i style="background:rgb(${c[1].join(',')})"></i>${names[i]}</span>`).join('');ml.hidden=false;sl.hidden=true;}
  else if(mode==='geology'&&terrainRenderer){const groups=[...new Set((layers.geology||[]).map(g=>g.group))];
    ml.innerHTML='<div class="ml-title">NHÓM ĐÁ (BẢN ĐỒ 1:200.000)</div>'+groups.map(g=>`<span><i style="background:${terrainRenderer.GEO_COLORS[g]||'#bbb'}"></i>${escapeHTML(g)}</span>`).join('');ml.hidden=false;sl.hidden=true;}
  else {ml.hidden=true;sl.hidden=false;}
}
document.getElementById('base-mode').addEventListener('click',e=>{const b=e.target.closest('button[data-mode]');if(b)setMode(b.dataset.mode);});
function syncOverlays(){terrainRenderer&&terrainRenderer.setOptions({water:$('layer-water').checked,yagi:$('layer-yagi').checked,faults:$('layer-faults').checked});
  $('lg-yagi').hidden=!$('layer-yagi').checked;$('lg-fault').hidden=!$('layer-faults').checked;$('lg-poi').hidden=!$('layer-places').checked;schedule();}
for(const id of ['layer-water','layer-yagi','layer-faults','layer-places']) $(id).addEventListener('change',syncOverlays);
$('layer-toggle').addEventListener('click',()=>{const p=$('layer-panel'),c=p.classList.toggle('collapsed');$('layer-toggle').setAttribute('aria-expanded',String(!c));});
document.addEventListener('keydown',e=>{if(e.target.closest('input,select,textarea'))return;
  if(e.key==='+'||e.key==='=')changeZoom(1.35);else if(e.key==='-'||e.key==='_')changeZoom(1/1.35);else if(e.key==='0')$('reset-view').click();
  else if(e.key==='ArrowLeft'){e.preventDefault();$('rotate-left').click();}else if(e.key==='ArrowRight'){e.preventDefault();$('rotate-right').click();}
  else if(e.key==='ArrowUp'){e.preventDefault();$('tilt-up').click();}else if(e.key==='ArrowDown'){e.preventDefault();$('tilt-down').click();}
  else if(e.key==='Escape'&&$('details').classList.contains('open'))$('close-details').click();});

// ================= Ưu tiên kiểm tra, tổng hợp, chia sẻ, xuất dữ liệu =================
// Điểm 0–100 = nhà trong 100 m (35) + vết trượt Yagi trong 300 m (20) + độ dốc (20) + đã xảy ra (15) + gần đứt gãy (10).
// Trọng số minh họa, cần cán bộ chuyên môn hiệu chỉnh trước khi dùng chính thức.
function computePriority(){
 const c01=v=>Math.max(0,Math.min(1,v)), fmtD=d=>!isFinite(d)?'không có dữ liệu':d>=1000?(d/1000).toFixed(1)+' km':Math.round(d)+' m';
 for(const p of points){
  const nb=(p.nearBuildings||[]).length, slope=p.do_doc_do, occurred=p.trang_thai==='Đã xảy ra';
  const factors=[
   {k:'Nhà, công trình trong 100 m',t:`${nb} công trình`,v:35*c01(nb/20),max:35},
   {k:'Vết trượt Yagi trong 300 m',t:`${p.yagiNear||0} vết`,v:20*c01((p.yagiNear||0)/8),max:20},
   {k:'Độ dốc tại điểm',t:slope!=null?`${slope}°`:'không có dữ liệu',v:slope!=null?20*c01((slope-5)/25):0,max:20},
   {k:'Lịch sử trượt lở',t:occurred?'đã xảy ra':'chưa ghi nhận',v:occurred?15:0,max:15},
   {k:'Khoảng cách tới đứt gãy',t:fmtD(p.faultNear),v:isFinite(p.faultNear)?10*c01((3000-p.faultNear)/2500):0,max:10},
  ];
  const score=Math.round(factors.reduce((s,f)=>s+f.v,0));
  p.prio={score,factors,level:Object.keys(LEVELS).find(k=>score>=LEVELS[k].min)};
 }
 [...points].sort((a,b)=>b.prio.score-a.prio.score||(b.nearBuildings||[]).length-(a.nearBuildings||[]).length).forEach((p,i)=>p.prio.rank=i+1);
}
function updateSummary(){
 const body=$('summary-body');if(!body)return;
 const pois=new Set();for(const p of visible) for(const {o,d} of p.poisNear||[]) if(d<=500) pois.add(o);
 const hi=visible.filter(p=>['rat_cao','cao'].includes(levelOf(p))).length, withHouses=visible.filter(p=>(p.nearBuildings||[]).length>0).length;
 const byArea={};for(const p of visible){const a=areaOf(p),r=byArea[a]||(byArea[a]={n:0,h:new Set(),hi:0});r.n++;if(['rat_cao','cao'].includes(levelOf(p)))r.hi++;for(const b of p.nearBuildings||[])r.h.add(b);}
 const rows=Object.entries(byArea).sort((a,b)=>b[1].n-a[1].n), maxN=Math.max(1,...rows.map(r=>r[1].n));
 const top=[...visible].sort((a,b)=>a.prio.rank-b.prio.rank).slice(0,10);
 const stat=(n,t)=>`<div class="sum-stat"><strong>${n}</strong><span>${t}</span></div>`;
 $('sum-sub').textContent=`· ${visible.length}/${points.length} điểm`;
 body.innerHTML=`<div class="sum-grid">${stat(impacted.size,'nhà, công trình trong vùng 100 m')}${stat(pois.size,'cơ sở thiết yếu trong 500 m')}${stat(hi,'điểm ưu tiên cao, rất cao')}${stat(withHouses,'điểm có nhà trong vùng 100 m')}</div>`+
  `<div class="sum-label">THEO ĐỊA BÀN <small>bấm để lọc</small></div><ul class="sum-areas">${rows.map(([a,r])=>`<li><button data-area="${escapeHTML(a)}" class="${$('f-area').value===a?'on':''}"><span>${escapeHTML(a)}</span><i><em style="width:${r.n/maxN*100}%"></em><em class="hi" style="width:${r.hi/maxN*100}%"></em></i><b>${r.n}</b><small>${r.h.size} nhà</small></button></li>`).join('')}</ul>`+
  `<div class="sum-label">10 ĐIỂM CẦN KIỂM TRA TRƯỚC</div><ol class="sum-top">${top.map(p=>`<li><button data-index="${points.indexOf(p)}" class="${p===selected?'on':''}"><span class="point-score" style="--c:${LEVELS[levelOf(p)].color}">${p.prio.score}</span><span class="t"><b>${escapeHTML(label(p))}</b><small>${escapeHTML(areaOf(p))} · ${(p.nearBuildings||[]).length} nhà · ${p.yagiNear||0} vết Yagi</small></span></button></li>`).join('')||'<li class="empty">Không có điểm nào.</li>'}</ol>`+
  `<button class="small-btn wide" id="sum-export">Xuất danh sách đang lọc (CSV) ⤓</button>`;
}
$('summary-body').addEventListener('click',e=>{
 const a=e.target.closest('[data-area]');if(a){$('f-area').value=$('f-area').value===a.dataset.area?'':a.dataset.area;updateList();return;}
 const t=e.target.closest('[data-index]');if(t){selectPoint(points[Number(t.dataset.index)]);return;}
 if(e.target.closest('#sum-export')) exportCSV();
});
$('summary-toggle').addEventListener('click',()=>{const s=$('summary'),c=s.classList.toggle('collapsed');$('summary-toggle').setAttribute('aria-expanded',String(!c));});
$('export-csv').addEventListener('click',exportCSV);
$('help').addEventListener('click',()=>{const h=$('kbd-hint');h.hidden=!h.hidden;$('help').setAttribute('aria-expanded',String(!h.hidden));$('help').classList.toggle('active',!h.hidden);});
// Màn hình nhỏ: thu gọn sẵn bảng lớp và bảng tổng hợp để không che bản đồ.
if(innerWidth<1100||innerHeight<760){$('layer-panel').classList.add('collapsed');$('layer-toggle').setAttribute('aria-expanded','false');$('summary').classList.add('collapsed');$('summary-toggle').setAttribute('aria-expanded','false');}

function copyText(text,btn){
 const done=ok=>{if(!btn)return;const old=btn.textContent;btn.textContent=ok?'Đã chép ✓':'Không chép được';setTimeout(()=>btn.textContent=old,1400);};
 if(navigator.clipboard&&window.isSecureContext) navigator.clipboard.writeText(text).then(()=>done(true),()=>done(false));
 else{const ta=document.createElement('textarea');ta.value=text;ta.style.position='fixed';ta.style.opacity='0';document.body.appendChild(ta);ta.select();let ok=false;try{ok=document.execCommand('copy');}catch{}ta.remove();done(ok);}
}
function exportCSV(){
 const cols=[['Hạng ưu tiên',p=>p.prio.rank],['Điểm ưu tiên (0-100)',p=>p.prio.score],['Mức ưu tiên',p=>LEVELS[levelOf(p)].name],['Mã vị trí',p=>p.ma_vi_tri],['Tên điểm',p=>label(p)],['Địa bàn cũ',p=>areaOf(p)],['Trạng thái',p=>p.trang_thai],
  ['Nhà trong 100 m',p=>(p.nearBuildings||[]).length],['Vết trượt Yagi trong 300 m',p=>p.yagiNear],['Tới vết trượt Yagi gần nhất (m)',p=>p.yagiNearest!=null?Math.round(p.yagiNearest):''],['Tới đứt gãy gần nhất (m)',p=>isFinite(p.faultNear)?Math.round(p.faultNear):''],
  ['Cơ sở thiết yếu trong 500 m',p=>(p.poisNear||[]).length],['Độ dốc (độ)',p=>p.do_doc_do],['Độ cao (m)',p=>p.cao_do_m],['Mưa TB năm (mm)',p=>p.mua_tb_nam_mm],['Độ tin cậy vị trí',p=>p.do_tin_cay_vi_tri],['Nền địa chất',p=>p.geo?.group],
  ['Cần rà soát',p=>p.co_cap_trung_can_ra_soat?'Có':''],['Vĩ độ',p=>(+p.lat_wgs84).toFixed(6)],['Kinh độ',p=>(+p.lon_wgs84).toFixed(6)],['Nguồn',p=>p.nguon]];
 const cell=v=>{const s=v==null?'':String(v);return /[",;\n]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;};
 const csv='﻿'+[cols.map(c=>cell(c[0])).join(','),...visible.map(p=>cols.map(c=>cell(c[1](p))).join(','))].join('\r\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
 a.download=`yen-bai-diem-truot-lo-${new Date().toISOString().slice(0,10)}.csv`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
function mapSnapshot(){
 try{render();const w=canvas.width,h=canvas.height,c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');
  x.fillStyle='#10231c';x.fillRect(0,0,w,h);const gl=$('terrain-gl');if(gl.width&&gl.height)x.drawImage(gl,0,0,w,h);x.drawImage(canvas,0,0);return c.toDataURL('image/jpeg',.88);}
 catch(e){console.warn('Không chụp được bản đồ',e);return null;}
}
function printPoint(p){
 const sheet=$('print-sheet'), img=mapSnapshot(), now=new Date().toLocaleString('vi-VN');
 sheet.innerHTML=`<header><div><small>PHIẾU THÔNG TIN ĐIỂM TRƯỢT LỞ · PHƯỜNG YÊN BÁI</small><h1>${escapeHTML(label(p))}</h1></div><div class="ps-meta">In lúc ${escapeHTML(now)}<br>${escapeHTML(location.href)}</div></header>`+
  (img?`<img src="${img}" alt="Ảnh chụp bản đồ quanh điểm">`:'')+`<div class="ps-body">${$('detail-content').innerHTML}</div>`+
  `<footer>Dữ liệu tham khảo, cần kiểm chứng tại thực địa. Điểm ưu tiên là chỉ số tự tính, không phải cấp cảnh báo chính thức.</footer>`;
 sheet.querySelector('.detail-actions')?.remove();
 document.body.classList.add('printing');
 const done=()=>{document.body.classList.remove('printing');sheet.innerHTML='';removeEventListener('afterprint',done);};
 addEventListener('afterprint',done);
 const im=sheet.querySelector('img');if(im&&!im.complete)im.onload=()=>print();else setTimeout(()=>print(),50);
}
function openFromHash(){
 const code=decodeURIComponent(location.hash.slice(1));if(!code||!points.length)return;
 const p=points.find(q=>q.ma_vi_tri===code);if(p&&p!==selected)selectPoint(p);
}
addEventListener('hashchange',openFromHash);
