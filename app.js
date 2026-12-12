/* Lake Finder – MN + ND fishing map. Static app; all data comes from official public sources. */
(function(){
'use strict';
var DATA_DATE = 'Dec 12, 2026';
var MN_GIS = 'https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_dnr';
var MN_BATHY = MN_GIS + '/water_lake_bathymetry/MapServer';
var MN_API = 'https://services.dnr.state.mn.us/api/lakefinder';
var MN_ICE = 'https://maps.dnr.state.mn.us/cgi-bin/climatology';
var ND_FW = 'https://ndgishub.nd.gov/arcgis/rest/services/Applications/GNF_FishingWaters/MapServer';
var ND_CONT = 'https://ndgishub.nd.gov/arcgis/rest/services/Applications/GNF_LakeContoursCached/MapServer';
var LINKS = {
  mnRegsBooklet: 'https://www.dnr.state.mn.us/fishing_regs.pdf',
  mnRegsPage: 'https://www.dnr.state.mn.us/regulations/fishing/index.html',
  mnInland: 'https://www.dnr.state.mn.us/fishing/regs.html?topic=inland&section=seasons_and_limits',
  mnBorderND: 'https://www.dnr.state.mn.us/fishing/regs.html?topic=border&section=nd',
  mnSeasons: 'https://www.dnr.state.mn.us/fishing/seasons.html',
  mnLakeFinder: 'https://www.dnr.state.mn.us/lakefind/index.html',
  mnIceThick: 'https://www.dnr.state.mn.us/safety/ice/thickness.html',
  mnIceSafety: 'https://www.dnr.state.mn.us/safety/ice/index.html',
  mnIceOut: 'https://www.dnr.state.mn.us/ice_out/index.html',
  mnCheckIce: 'https://www.dnr.state.mn.us/safety/ice/check-ice-thickness.html',
  ndRegs: 'https://gf.nd.gov/regulations/fishing',
  ndIceSafety: 'https://gf.nd.gov/ice-safety',
  ndIceFishing: 'https://gf.nd.gov/fishing/ice-fishing',
  ndFishingWaters: 'https://gf.nd.gov/gnf/maps/fishing/'
};

function $(s){return document.querySelector(s);}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function fmtNum(n){return n==null?'—':Number(n).toLocaleString('en-US',{maximumFractionDigits:0});}
function toast(msg,ms){var t=$('#toast');t.textContent=msg;t.hidden=false;clearTimeout(toast._t);toast._t=setTimeout(function(){t.hidden=true;},ms||2600);}
function getJSON(url,timeout){
  var ctl=('AbortController' in window)?new AbortController():null;
  var to=setTimeout(function(){ctl&&ctl.abort();},timeout||15000);
  return fetch(url,ctl?{signal:ctl.signal}:{}).then(function(r){clearTimeout(to);if(!r.ok)throw new Error('HTTP '+r.status);return r.json();});
}
function qs(o){return Object.keys(o).map(function(k){return encodeURIComponent(k)+'='+encodeURIComponent(o[k]);}).join('&');}
function haversine(a,b){var R=6371000,toR=Math.PI/180;var dLat=(b[0]-a[0])*toR,dLon=(b[1]-a[1])*toR;var x=Math.sin(dLat/2)*Math.sin(dLat/2)+Math.cos(a[0]*toR)*Math.cos(b[0]*toR)*Math.sin(dLon/2)*Math.sin(dLon/2);return 2*R*Math.asin(Math.sqrt(x));}
function miles(m){var mi=m/1609.344;return mi<0.1?(Math.round(m*3.281)+' ft'):(mi<10?mi.toFixed(1):Math.round(mi))+' mi';}
function navUrl(lat,lon){return 'https://www.google.com/maps/dir/?api=1&destination='+lat+','+lon;}
function mmdd(iso){ // DNR median dates use placeholder year 2099; show month/day only
  if(!iso)return '—'; var p=iso.split('-'); if(p.length<3)return iso;
  var d=new Date(Date.UTC(+p[0],+p[1]-1,+p[2]));
  return d.toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
}
function fullDate(iso){ if(!iso)return '—'; var p=iso.split('-'); var d=new Date(Date.UTC(+p[0],+p[1]-1,+p[2])); return d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}); }

/* ---------- Map ---------- */
var map = L.map('map',{zoomControl:false,preferCanvas:true,tap:true}).setView([46.27,-96.6],9);
L.control.zoom({position:'bottomright'}).addTo(map);
L.control.scale({imperial:true,metric:false,position:'bottomleft'}).addTo(map);
var bases = {
  topo: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,subdomains:'abc',attribution:'© OpenStreetMap contributors'}),
  sat: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'Imagery © Esri, Maxar, Earthstar Geographics'}),
  dark: L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',{maxZoom:19,subdomains:'abcd',attribution:'© OpenStreetMap contributors © CARTO'})
};
var prefs = {}; try{prefs=JSON.parse(localStorage.getItem('lf_prefs')||'{}');}catch(e){}
prefs.base = prefs.base||'topo';
prefs.ov = prefs.ov||{mnDepth:true,ndDepth:true,mnAcc:true,ndAcc:true,iceOut:false};
function savePrefs(){try{localStorage.setItem('lf_prefs',JSON.stringify(prefs));}catch(e){}}
var curBase = bases[prefs.base]||bases.topo; curBase.addTo(map);

// MN DNR bathymetry: dynamic export from the MapServer, requested as 256px web-mercator tiles
var MNBathy = L.TileLayer.extend({
  getTileUrl:function(c){
    var size=2*20037508.342789244/Math.pow(2,c.z);
    var xmin=-20037508.342789244+c.x*size, ymax=20037508.342789244-c.y*size;
    var r=window.devicePixelRatio>1?512:256;
    return MN_BATHY+'/export?'+qs({bbox:[xmin,ymax-size,xmin+size,ymax].join(','),bboxSR:3857,imageSR:3857,size:r+','+r,format:'png32',transparent:true,layers:'show:3,0',f:'image'});
  }
});
map.createPane('depth'); map.getPane('depth').style.zIndex=350;
var overlays = {
  mnDepth: new MNBathy('',{pane:'depth',className:'mn-bathy',minZoom:10,maxZoom:20,bounds:L.latLngBounds([43.45,-97.3],[49.45,-89.4]),opacity:0.9,attribution:'Bathymetry: MN DNR'}),
  ndDepth: L.tileLayer(ND_CONT+'/tile/{z}/{y}/{x}',{pane:'depth',minZoom:7,maxZoom:20,maxNativeZoom:19,bounds:L.latLngBounds([45.9,-104.1],[49.05,-96.5]),opacity:0.8,errorTileUrl:'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',attribution:'Lake contours: ND Game & Fish / ND GIS Hub'}),
  mnAcc: L.layerGroup(), ndAcc: L.layerGroup(), iceOut: L.layerGroup()
};
var canvasR = L.canvas({padding:0.3,tolerance:8});

/* ---------- Data ---------- */
var LAKES=[], MNACC=null, NDACC=null, ICEOUT=null;
var dataReady = Promise.all([
  getJSON('data/lakes.json',30000).then(function(d){LAKES=d;}),
  getJSON('data/mn_access.geojson',30000).then(function(d){MNACC=d.features;buildMNAcc();}),
  getJSON('data/nd_access.geojson',30000).then(function(d){NDACC=d.features;buildNDAcc();})
]).catch(function(e){toast('Could not load bundled data: '+e.message,5000);});

function buildMNAcc(){
  MNACC.forEach(function(f){
    var p=f.properties,c=f.geometry.coordinates;
    var carry=(p.lt||'').indexOf('Carry')===0;
    var m=L.circleMarker([c[1],c[0]],{renderer:canvasR,radius:7,weight:2,color:'#fff',fillColor:carry?'#26a69a':'#2e7d32',fillOpacity:1});
    m.on('click',function(e){L.DomEvent.stop(e);showAccess('MN',f);});
    overlays.mnAcc.addLayer(m);
  });
}
function buildNDAcc(){
  NDACC.forEach(function(f){
    var p=f.properties,c=f.geometry.coordinates;
    var m=L.circleMarker([c[1],c[0]],{renderer:canvasR,radius:7,weight:2,color:'#fff',fillColor:p.r?'#ef6c00':'#8e24aa',fillOpacity:1});
    m.on('click',function(e){L.DomEvent.stop(e);showAccess('ND',f);});
    overlays.ndAcc.addLayer(m);
  });
}
function loadIceOut(){
  if(ICEOUT)return Promise.resolve(ICEOUT);
  var yr=new Date().getFullYear();
  return getJSON(MN_ICE+'/ice_out_by_year.cgi?year='+yr,20000).then(function(d){
    var res=(d&&d.results)||[];
    if(!res.filter(function(r){return r.ice_out_date;}).length){ return getJSON(MN_ICE+'/ice_out_by_year.cgi?year='+(yr-1),20000).then(function(d2){return {year:yr-1,res:(d2&&d2.results)||[]};}); }
    return {year:yr,res:res};
  }).then(function(o){
    ICEOUT=o;
    o.res.forEach(function(r){
      if(!r.lat||!r.ice_out_date)return;
      var m=L.circleMarker([r.lat,r.lon],{renderer:canvasR,radius:5,weight:1,color:'#fff',fillColor:'#81d4fa',fillOpacity:.95});
      m.on('click',function(e){L.DomEvent.stop(e);openLake({s:'MN',id:r.id,n:r.name,y:r.lat,x:r.lon});});
      m.bindTooltip(esc(r.name)+': ice out '+fullDate(r.ice_out_date));
      overlays.iceOut.addLayer(m);
    });
    return o;
  });
}
function applyOverlays(){
  Object.keys(overlays).forEach(function(k){
    var on=!!prefs.ov[k];
    if(on&&!map.hasLayer(overlays[k])){ if(k==='iceOut'){loadIceOut().then(function(){map.addLayer(overlays.iceOut);}).catch(function(){toast('MN DNR ice-out service did not respond');});} else map.addLayer(overlays[k]); }
    if(!on&&map.hasLayer(overlays[k]))map.removeLayer(overlays[k]);
  });
  $('#depthLegend').hidden=!(prefs.ov.mnDepth||prefs.ov.ndDepth)||map.getZoom()<11;
}
applyOverlays();
map.on('zoomend',function(){$('#depthLegend').hidden=!(prefs.ov.mnDepth||prefs.ov.ndDepth)||map.getZoom()<11;});

/* ---------- Bottom sheet ---------- */
var sheet=$('#sheet'), body=$('#sheetBody');
function openSheet(html,state){body.innerHTML=html;body.scrollTop=0;sheet.className=state||'half';}
function closeSheet(){sheet.className='collapsed';}
$('#sheetClose').onclick=closeSheet;
(function(){ // drag handle: tap toggles half/full, swipe down closes
  var g=$('#grab'),y0=null;
  g.addEventListener('pointerdown',function(e){y0=e.clientY;});
  g.addEventListener('pointerup',function(e){if(y0==null)return;var dy=e.clientY-y0;y0=null;
    if(dy>40){ if(sheet.classList.contains('full'))sheet.className='half'; else closeSheet(); }
    else if(dy<-40||Math.abs(dy)<6){ sheet.className=sheet.classList.contains('full')?'half':'full'; }});
})();
var REG_NOTE='<div class="warnbox"><b>Check official regulations before fishing.</b> Rules change; this app links to the MN DNR and ND Game &amp; Fish sources and does not replace them.</div>';

/* ---------- Geolocation ---------- */
var me={marker:null,acc:null,follow:false,watch:null,last:null};
var meIcon=L.divIcon({className:'',html:'<div class="me-dot"></div>',iconSize:[18,18],iconAnchor:[9,9]});
function startLocate(){
  if(!('geolocation' in navigator)){toast('Location is not available on this device');return;}
  if(me.watch!=null){ me.follow=true; updateLocBtn(); if(me.last)map.setView(me.last,Math.max(map.getZoom(),14)); return; }
  toast('Finding your location…');
  me.follow=true; updateLocBtn();
  me.watch=navigator.geolocation.watchPosition(function(pos){
    var ll=[pos.coords.latitude,pos.coords.longitude]; var first=!me.last; me.last=ll;
    if(!me.marker){me.marker=L.marker(ll,{icon:meIcon,interactive:false,zIndexOffset:1000}).addTo(map);me.acc=L.circle(ll,{radius:pos.coords.accuracy,color:'#1e88e5',weight:1,fillOpacity:.08,interactive:false}).addTo(map);}
    else{me.marker.setLatLng(ll);me.acc.setLatLng(ll).setRadius(pos.coords.accuracy);}
    if(me.follow)map.setView(ll,first?Math.max(map.getZoom(),14):map.getZoom(),{animate:!first});
  },function(err){toast(err.code===1?'Location permission denied. Enable it in your browser settings.':'Could not get location ('+err.message+')',4500);me.follow=false;updateLocBtn();if(err.code===1){navigator.geolocation.clearWatch(me.watch);me.watch=null;}},{enableHighAccuracy:true,maximumAge:5000,timeout:20000});
}
function updateLocBtn(){var b=$('#btnLocate');b.classList.toggle('follow',me.follow);b.title=me.follow?'Following your location':'My location';}
$('#btnLocate').onclick=startLocate;
map.on('dragstart',function(){if(me.follow){me.follow=false;updateLocBtn();}});

/* ---------- Search ---------- */
var sIn=$('#search'), sRes=$('#results'), sClr=$('#searchClear'), selIdx=-1, lastHits=[];
function norm(s){return (s||'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\b(lake|lk|the)\b/g,' ').replace(/\s+/g,' ').trim();}
function doSearch(){
  var q=norm(sIn.value); sClr.hidden=!sIn.value;
  if(q.length<2){sRes.hidden=true;return;}
  var center=me.last||[map.getCenter().lat,map.getCenter().lng];
  var hits=[];
  for(var i=0;i<LAKES.length;i++){var L0=LAKES[i];var n=norm(L0.n),n2=norm(L0.n2);var sc=-1;
    if(n===q||n2===q)sc=0;else if(n.indexOf(q)===0||n2.indexOf(q)===0)sc=1;else if(n.indexOf(q)>=0||n2.indexOf(q)>=0||((L0.co||'').toLowerCase().indexOf(q)===0&&q.length>3))sc=2;
    if(sc>=0)hits.push({l:L0,sc:sc,d:haversine(center,[L0.y,L0.x])});}
  hits.sort(function(a,b){return a.sc-b.sc||a.d-b.d;});
  lastHits=hits.slice(0,40); selIdx=-1;
  if(!lastHits.length){sRes.innerHTML='<li>No matches. Try part of the name.</li>';sRes.hidden=false;return;}
  sRes.innerHTML=lastHits.map(function(h,i){var l=h.l;
    var sub=[l.co?l.co+' Co.':null,l.a?fmtNum(l.a)+' ac':null,miles(h.d)+' away'].filter(Boolean).join(' · ');
    return '<li role="option" data-i="'+i+'"><span class="badge '+l.s+'">'+l.s+'</span>'+esc(l.n)+(l.n2?' <span class="sub">('+esc(l.n2)+')</span>':'')+'<div class="sub">'+esc(sub)+'</div></li>';}).join('');
  sRes.hidden=false;
}
sIn.addEventListener('input',function(){dataReady.then(doSearch);});
sIn.addEventListener('keydown',function(e){
  if(e.key==='Enter'){var h=lastHits[selIdx>=0?selIdx:0];if(h){pick(h.l);}e.preventDefault();}
  else if(e.key==='ArrowDown'||e.key==='ArrowUp'){selIdx=Math.max(0,Math.min(lastHits.length-1,selIdx+(e.key==='ArrowDown'?1:-1)));[].forEach.call(sRes.children,function(li,i){li.classList.toggle('sel',i===selIdx);});e.preventDefault();}
  else if(e.key==='Escape'){sRes.hidden=true;}
});
sRes.addEventListener('click',function(e){var li=e.target.closest('li[data-i]');if(li)pick(lastHits[+li.dataset.i].l);});
sClr.onclick=function(){sIn.value='';sRes.hidden=true;sClr.hidden=true;sIn.focus();};
function pick(l){sRes.hidden=true;sIn.blur();me.follow=false;updateLocBtn();openLake(l,true);}

/* ---------- Lake details ---------- */
var lakeMarker=null;
function markLake(lat,lon){ if(lakeMarker)map.removeLayer(lakeMarker); lakeMarker=L.circleMarker([lat,lon],{radius:11,color:'#ffcc66',weight:3,fill:false,interactive:false}).addTo(map); }
function nearestAccess(lat,lon,lakeId,state,max){
  var out=[];
  function add(arr,st){(arr||[]).forEach(function(f){var c=f.geometry.coordinates,p=f.properties;var d=haversine([lat,lon],[c[1],c[0]]);
    var same=lakeId&&((st==='MN'&&p.id===lakeId)||(st==='ND'&&state==='ND'&&p.lc&&String(p.lc)===String(lakeId)));
    if(same||d<8000)out.push({f:f,st:st,d:d,same:same});});}
  add(MNACC,'MN'); add(NDACC,'ND');
  out.sort(function(a,b){return (b.same-a.same)||(a.d-b.d);});
  return out.slice(0,max||6);
}
function accessListHtml(list){
  if(!list.length)return '<p class="note">No public access in the bundled MN DNR / ND Game &amp; Fish data within 5 miles.</p>';
  return '<ul class="list">'+list.map(function(a,i){var p=a.f.properties;
    var kind=a.st==='MN'?(p.lt||'Access'):(p.r?'Boat ramp':(p.it||[]).slice(0,2).join(', '));
    return '<li class="tap" data-acc="'+i+'"><span class="badge '+a.st+'">'+a.st+'</span><b>'+esc(p.n||'Access')+'</b><div class="sub">'+esc(kind)+' · '+miles(a.d)+(p.lk?' · '+esc(p.lk):'')+'</div></li>';}).join('')+'</ul>';
}
function wireAccessList(list){ [].forEach.call(body.querySelectorAll('[data-acc]'),function(li){li.onclick=function(){var a=list[+li.dataset.acc];showAccess(a.st,a.f,true);};}); }

function openLake(l,fly){
  if(fly){ map.setView([l.y,l.x],Math.max(map.getZoom(),13)); }
  markLake(l.y,l.x);
  if(l.s==='MN')return openMNLake(l.id,l);
  return openNDLake(l);
}
function linkBtn(href,label,primary){return '<a class="btn'+(primary?' primary':'')+'" href="'+esc(href)+'" target="_blank" rel="noopener">'+label+'</a>';}

function openMNLake(id,hint){
  openSheet('<h2>'+esc(hint&&hint.n||'Minnesota lake')+'</h2><p class="sub"><span class="spinner"></span> Loading MN DNR LakeFinder…</p>');
  var lf=getJSON(MN_API+'/by_id/v1/?id='+encodeURIComponent(id)).then(function(d){return d&&d.results&&d.results[0];});
  var ice=getJSON(MN_ICE+'/ice_out_by_lake.cgi?id='+encodeURIComponent(id)).then(function(d){return d&&d.result;}).catch(function(){return null;});
  Promise.all([lf,ice,dataReady]).then(function(r){
    var k=r[0],io=r[1];
    if(!k){openSheet('<h2>'+esc(hint&&hint.n||'Lake')+'</h2><p>LakeFinder has no record for this lake ID ('+esc(id)+').</p>'+linkBtn(LINKS.mnLakeFinder,'Open LakeFinder'));return;}
    var pt=k.point&&k.point['epsg:4326']; var lat=pt?pt[1]:hint.y, lon=pt?pt[0]:hint.x;
    var mo=k.morphology||{};
    var h='<h2>'+esc(k.name)+' Lake</h2><div class="sub"><span class="badge MN">MN</span>'+esc(k.county)+' County'+(k.nearest_town?' · near '+esc(k.nearest_town):'')+' · DOW '+esc(k.id)+'</div>';
    h+='<div class="stats"><div class="stat"><b>'+fmtNum(mo.area)+'</b><span>acres</span></div><div class="stat"><b>'+(mo.max_depth!=null?mo.max_depth+' ft':'—')+'</b><span>max depth</span></div><div class="stat"><b>'+(mo.mean_depth!=null?mo.mean_depth+' ft':'—')+'</b><span>mean depth</span></div><div class="stat"><b>'+(mo.littoral_area&&mo.area?Math.round(100*mo.littoral_area/mo.area)+'%':'—')+'</b><span>littoral (&lt;15 ft)</span></div></div>';
    var lfUrl='https://www.dnr.state.mn.us/lakefind/lake.html?id='+k.id;
    h+='<div class="links">'+linkBtn(navUrl(lat,lon),'🧭 Directions',true)+
      (k.resources&&k.resources.lakeMap?linkBtn('https://www.dnr.state.mn.us/lakefind/showmap.html?downum='+k.id,'🗺️ Depth map'):'')+
      (k.resources&&k.resources.lakeSurvey?linkBtn('https://www.dnr.state.mn.us/lakefind/showreport.html?downum='+k.id,'🐟 Fish survey'):'')+
      linkBtn(lfUrl,'LakeFinder page')+'</div>';
    // Regulations
    h+='<h3>Fishing regulations</h3>';
    var sp=k.specialFishingRegs||[];
    if(sp.length){
      h+='<p class="note">Special / experimental regulations listed by MN DNR LakeFinder for this lake:</p>';
      sp.forEach(function(g){ if(g.location)h+='<p class="note"><b>Applies to:</b> '+esc(g.location)+'</p>'; (g.regs||[]).forEach(function(rg){h+='<div class="reg"><b>'+esc((rg.species||[]).join(', '))+'</b>'+esc(rg.text)+'</div>';}); });
    } else h+='<p>LakeFinder lists <b>no special or experimental regulations</b> for this lake, so statewide '+(k.border?'border-water':'inland')+' rules apply.</p>';
    if(k.border)h+='<p class="note">This is a border water ('+esc(k.border)+'). Border-water rules differ from inland rules.</p>';
    h+='<div class="links">'+linkBtn(k.border?('https://www.dnr.state.mn.us/fishing/regs.html?topic=border&section='+encodeURIComponent(k.border)):LINKS.mnInland,'Seasons &amp; limits')+linkBtn(LINKS.mnRegsBooklet,'2026 MN regs booklet (PDF)')+'</div>';
    h+=REG_NOTE;
    // Species / AIS
    var fish=(k.fishSpecies||[]).join(',').split(',').map(function(s){return s.trim();}).filter(Boolean);
    if(fish.length)h+='<h3>Fish species (DNR surveys)</h3><p>'+esc(fish.join(', '))+'</p>';
    if((k.invasiveSpecies||[]).length)h+='<div class="dangerbox"><b>Infested water:</b> '+esc(k.invasiveSpecies.join(', '))+'. Follow MN aquatic invasive species rules (drain, clean, dispose of bait).</div>';
    // Ice
    h+='<h3>Ice (MN DNR ice-out records)</h3>';
    if(io&&io.values&&io.values.length){
      var last=io.values.slice().sort(function(a,b){return a.date<b.date?1:-1;})[0];
      h+='<table><tr><th>Latest ice-out on record</th><td>'+fullDate(last.date)+'</td></tr><tr><th>Median ice-out</th><td>'+mmdd(io.ice_out_median_since_1950)+'</td></tr><tr><th>Earliest</th><td>'+fullDate(io.ice_out_earliest)+'</td></tr><tr><th>Latest</th><td>'+fullDate(io.ice_out_latest)+'</td></tr><tr><th>Years recorded</th><td>'+io.values.length+' (since '+(io.ice_out_first_year||'').slice(0,4)+')</td></tr></table>';
      h+='<p class="src">Source: MN DNR State Climatology Office (live).</p>';
    } else h+='<p class="note">No ice-out records for this lake in the MN DNR database.</p>';
    h+='<p class="note">No agency measures ice thickness on this lake. Check ice yourself. <a href="#" data-open="ice">Ice thickness guide ›</a></p>';
    // Accesses
    var near=nearestAccess(lat,lon,k.id,'MN',6);
    h+='<h3>Public accesses</h3>'+accessListHtml(near);
    openSheet(h,'half'); wireAccessList(near); wireInner();
  }).catch(function(e){openSheet('<h2>'+esc(hint&&hint.n||'Lake')+'</h2><p>MN DNR LakeFinder did not respond ('+esc(e.message)+'). You may be offline.</p>'+linkBtn('https://www.dnr.state.mn.us/lakefind/lake.html?id='+id,'Open LakeFinder page'));});
}

function openNDLake(l){
  var h0='<h2>'+esc(l.n)+'</h2><div class="sub"><span class="badge ND">ND</span>'+(l.m?esc(l.m):'North Dakota Game &amp; Fish managed water')+'</div>';
  openSheet(h0+'<p class="sub"><span class="spinner"></span> Loading ND Game &amp; Fish data…</p>');
  var q=getJSON(ND_FW+'/7/query?'+qs({where:"LAKE='"+String(l.id).replace(/'/g,"''")+"'",outFields:'FishStatus,Directions,Status',returnGeometry:false,f:'json'})).then(function(d){return d.features&&d.features[0]&&d.features[0].attributes;}).catch(function(){return null;});
  Promise.all([q,dataReady]).then(function(r){
    var a=r[0]||{};
    var h=h0;
    h+='<div class="stats"><div class="stat"><b>'+fmtNum(l.a)+'</b><span>acres</span></div><div class="stat"><b>'+(l.d!=null?(Math.round(l.d*10)/10)+' ft':'—')+'</b><span>max depth</span></div></div>';
    h+='<div class="links">'+linkBtn(navUrl(l.y,l.x),'🧭 Directions',true)+(l.c?linkBtn(l.c,'🗺️ Contour map (PDF)'):'')+linkBtn(LINKS.ndFishingWaters,'ND fishing waters')+'</div>';
    if(!l.c)h+='<p class="note">ND Game &amp; Fish does not list a contour map for this water.</p>';
    if(l.sp)h+='<h3>Sport fish present</h3><p>'+esc(l.sp)+'</p>';
    if(a.FishStatus)h+='<h3>Fisheries status (ND Game &amp; Fish)</h3><p>'+esc(a.FishStatus)+'</p>';
    if(a.Directions)h+='<p class="note"><b>Directions:</b> '+esc(a.Directions)+'</p>';
    h+='<h3>Fishing regulations</h3><p>Statewide rules come from the <b>2026–28 ND Fishing Proclamation</b> (Apr 1, 2026 – Mar 31, 2028). Some waters have special limits, closures or tackle rules listed in the proclamation.</p><div class="links">'+linkBtn(LINKS.ndRegs,'ND fishing regulations')+'<a class="btn" href="#" data-open="regs">Statewide limits ›</a></div>'+REG_NOTE;
    h+='<h3>Ice</h3><p class="note">North Dakota has no official ice-thickness or ice-out reports for individual lakes. Check ice yourself. <a href="#" data-open="ice">Ice thickness guide ›</a></p>';
    var near=nearestAccess(l.y,l.x,l.id,'ND',6);
    h+='<h3>Boat ramps &amp; access</h3>'+accessListHtml(near);
    openSheet(h,'half'); wireAccessList(near); wireInner();
  });
}

/* ---------- Access details ---------- */
function showAccess(st,f,fromLake){
  var p=f.properties,c=f.geometry.coordinates,lat=c[1],lon=c[0],h='';
  if(st==='MN'){
    h='<h2>'+esc(p.n||'Water access')+'</h2><div class="sub"><span class="badge MN">MN</span>'+esc(p.lt||'Public water access')+(p.lk?' · '+esc(p.lk):'')+(p.co?' · '+esc(p.co)+' Co.':'')+'</div>';
    h+='<div class="stats"><div class="stat"><b>'+(p.nr||'—')+'</b><span>ramps</span></div><div class="stat"><b>'+(p.nd||'—')+'</b><span>docks</span></div><div class="stat"><b>'+(p.tp||'—')+'</b><span>trailer spots</span></div><div class="stat"><b>'+(p.wc||'—')+'</b><span>toilets</span></div></div>';
    h+='<table>'+(p.rs?'<tr><th>Ramp surface</th><td>'+esc(p.rs)+'</td></tr>':'')+(p.adm?'<tr><th>Managed by</th><td>'+esc(p.adm)+'</td></tr>':'')+(p.cp?'<tr><th>Car spots</th><td>'+p.cp+'</td></tr>':'')+'</table>';
    if(p.al)h+='<div class="warnbox"><b>Alert:</b> '+esc(p.al)+'</div>';
    if(p.dir)h+='<p class="note"><b>Directions:</b> '+esc(p.dir)+'</p>';
    h+='<div class="links">'+linkBtn(navUrl(lat,lon),'🧭 Navigate here',true)+(p.id?'<button class="btn" id="accLake">Lake details ›</button>':'')+'</div>';
    h+='<p class="src">Source: MN DNR Water Access Sites (MN Geospatial Commons), downloaded '+DATA_DATE+'.</p>';
  } else {
    h='<h2>'+esc(p.n||'Access')+'</h2><div class="sub"><span class="badge ND">ND</span>'+(p.r?'Boat ramp':'Fishing access')+(p.lk?' · '+esc(p.lk):'')+(p.co?' · '+esc(p.co)+' Co.':'')+'</div>';
    h+='<table>'+(p.rst?'<tr><th>Ramp status</th><td>'+esc(p.rst)+'</td></tr>':'')+(p.ramp?'<tr><th>Ramp</th><td>'+esc(p.ramp)+'</td></tr>':'')+(p.dock?'<tr><th>Dock</th><td>'+esc(p.dock)+'</td></tr>':'')+(p.wc?'<tr><th>Restroom</th><td>'+esc(p.wc)+'</td></tr>':'')+(p.cl?'<tr><th>Fish cleaning</th><td>'+esc(p.cl)+'</td></tr>':'')+(p.camp?'<tr><th>Camping</th><td>'+esc(p.camp)+'</td></tr>':'')+(p.acc?'<tr><th>Road</th><td>'+esc(p.acc)+'</td></tr>':'')+(p.fee?'<tr><th>Fee</th><td>'+esc(p.fee)+'</td></tr>':'')+(p.hc?'<tr><th>Accessible</th><td>Yes</td></tr>':'')+(p.own?'<tr><th>Owner</th><td>'+esc(p.own)+(p.ph?' · <a href="tel:'+esc(p.ph)+'">'+esc(p.ph)+'</a>':'')+'</td></tr>':'')+'</table>';
    if(p.it&&p.it.length)h+='<p class="note"><b>Facilities:</b> '+esc(p.it.join(', '))+'</p>';
    if(p.dir)h+='<p class="note"><b>Directions:</b> '+esc(p.dir)+'</p>';
    var lk=p.lc&&LAKES.filter(function(x){return x.s==='ND'&&String(x.id)===String(p.lc);})[0];
    h+='<div class="links">'+linkBtn(navUrl(lat,lon),'🧭 Navigate here',true)+(lk?'<button class="btn" id="accLake">Lake details ›</button>':'')+'</div>';
    h+='<p class="src">Source: ND Game &amp; Fish Fishing Facilities (ND GIS Hub), downloaded '+DATA_DATE+'. Ramp status can change with water levels.</p>';
  }
  openSheet(h,'half');
  var b=$('#accLake'); if(b)b.onclick=function(){
    if(st==='MN'){var l=LAKES.filter(function(x){return x.s==='MN'&&x.id===p.id;})[0]||{s:'MN',id:p.id,n:p.lk,y:lat,x:lon};openLake(l,false);}
    else openLake(lk,false);
  };
}

/* ---------- Tap on map: identify lake + nearest depth contour ---------- */
function distToSeg(p,a,b){var x=p[0],y=p[1],x1=a[0],y1=a[1],dx=b[0]-x1,dy=b[1]-y1;var t=dx||dy?((x-x1)*dx+(y-y1)*dy)/(dx*dx+dy*dy):0;t=Math.max(0,Math.min(1,t));var cx=x1+t*dx,cy=y1+t*dy;return Math.hypot(x-cx,y-cy);}
function nearestContour(url,lat,lon,field){
  return getJSON(url+'/query?'+qs({geometry:lon+','+lat,geometryType:'esriGeometryPoint',inSR:4326,spatialRel:'esriSpatialRelIntersects',distance:120,units:'esriSRUnit_Meter',outFields:field,returnGeometry:true,outSR:3857,f:'json'}),9000).then(function(d){
    var fs=(d&&d.features)||[]; if(!fs.length)return null;
    var p=L.CRS.EPSG3857.project(L.latLng(lat,lon)); var P=[p.x,p.y], best=null;
    fs.forEach(function(f){(f.geometry.paths||[]).forEach(function(path){for(var i=1;i<path.length;i++){var d0=distToSeg(P,path[i-1],path[i]);if(!best||d0<best.d)best={d:d0,v:f.attributes[field]};}});});
    return best;
  }).catch(function(){return null;});
}
map.on('click',function(e){
  var lat=e.latlng.lat,lon=e.latlng.lng; sRes.hidden=true;
  var z=map.getZoom(); if(z<10){toast('Zoom in and tap a lake for details');return;}
  var mnQ=(lon>-97.5)?getJSON(MN_API+'/by_point/v1/?'+qs({lat:lat,lon:lon,radius:150}),9000).then(function(d){var r=(d&&d.results)||[];return r.filter(function(x){return x.containsPoint;})[0]||null;}).catch(function(){return null;}):Promise.resolve(null);
  var ndQ=(lon<-96.4)?getJSON(ND_FW+'/7/query?'+qs({geometry:lon+','+lat,geometryType:'esriGeometryPoint',inSR:4326,spatialRel:'esriSpatialRelIntersects',outFields:'LAKE,Lake_Name',returnGeometry:false,f:'json'}),9000).then(function(d){return d.features&&d.features[0]&&d.features[0].attributes;}).catch(function(){return null;}):Promise.resolve(null);
  var depQ=(prefs.ov.mnDepth||prefs.ov.ndDepth)&&z>=12?Promise.all([
    prefs.ov.mnDepth&&lon>-97.5?nearestContour(MN_BATHY+'/0',lat,lon,'abs_depth'):null,
    prefs.ov.ndDepth&&lon<-96.4&&z>=13?nearestContour(ND_CONT+'/0',lat,lon,'CONTOUR'):null]):Promise.resolve([null,null]);
  toast('Looking up…',1200);
  Promise.all([mnQ,ndQ,depQ]).then(function(r){
    var mn=r[0],nd=r[1],dep=(r[2][0]||r[2][1]);
    if(dep)toast('Nearest mapped contour: '+Math.abs(dep.v)+' ft deep ('+Math.round(dep.d*Math.cos(lat*Math.PI/180))+' m away)',4000);
    if(mn){openLake({s:'MN',id:mn.id,n:mn.name,y:lat,x:lon},false);markLake(lat,lon);return;}
    if(nd){var l=LAKES.filter(function(x){return x.s==='ND'&&String(x.id)===String(nd.LAKE);})[0];if(l){openLake(l,false);return;}}
    if(!dep)toast('No lake record here. Tap inside a lake, or search by name.');
  });
});

/* ---------- Panels: layers, ice, regs ---------- */
function wireInner(){[].forEach.call(body.querySelectorAll('[data-open]'),function(a){a.onclick=function(e){e.preventDefault();(a.dataset.open==='ice'?showIce:showRegs)();};});}
$('#btnLayers').onclick=function(){
  openSheet($('#layersTpl').innerHTML,'full');
  [].forEach.call(body.querySelectorAll('input[name=base]'),function(r){r.checked=r.value===prefs.base;r.onchange=function(){map.removeLayer(curBase);curBase=bases[r.value];curBase.addTo(map);curBase.bringToBack();prefs.base=r.value;savePrefs();};});
  [].forEach.call(body.querySelectorAll('input[data-ov]'),function(c){c.checked=!!prefs.ov[c.dataset.ov];c.onchange=function(){prefs.ov[c.dataset.ov]=c.checked;savePrefs();applyOverlays();};});
};
function showIce(){
  var h='<h2>❄️ Ice</h2><div class="dangerbox"><b>There is no live ice-thickness feed for any lake.</b> The MN DNR says it "does not measure ice thickness on Minnesota lakes," and ND Game &amp; Fish doesn\'t publish per-lake readings either. Drill test holes as you go and ask a local bait shop or resort.</div>';
  h+='<h3>MN DNR guideline (new, clear ice only)</h3><table><tr><th>Ice</th><th>OK for</th></tr><tr><td>Under 4"</td><td>Stay off</td></tr><tr><td>4"</td><td>Ice fishing or other activities on foot</td></tr><tr><td>5"–7"</td><td>Snowmobile or small ATV</td></tr><tr><td>7"–8"</td><td>Side-by-side ATV</td></tr><tr><td>9"–10"</td><td>Small car or SUV</td></tr><tr><td>11"–12"</td><td>Medium SUV or small truck</td></tr><tr><td>13"</td><td>Medium truck</td></tr><tr><td>16"–17"</td><td>Heavy-duty truck</td></tr><tr><td>20"+</td><td>Heavy-duty truck with wheelhouse shelter</td></tr></table>';
  h+='<p class="note"><b>White (snow) ice is only about half as strong. Double these numbers on white ice.</b> Park vehicles at least 50 ft apart and move them every two hours.</p><p class="src">Source: <a href="'+LINKS.mnIceThick+'" target="_blank" rel="noopener">MN DNR General ice thickness guidelines</a>, checked '+DATA_DATE+'.</p>';
  h+='<h3>ND Game &amp; Fish rule of thumb</h3><table><tr><td>2"</td><td>Stay off</td></tr><tr><td>4"</td><td>Walking individual</td></tr><tr><td>6"</td><td>Snowmobile or ATV</td></tr><tr><td>8"–12"</td><td>Car or small pickup</td></tr><tr><td>12"–15"</td><td>Medium pickup</td></tr></table><p class="src">Source: <a href="'+LINKS.ndIceSafety+'" target="_blank" rel="noopener">ND Game &amp; Fish Ice Safety</a>, checked '+DATA_DATE+'.</p>';
  h+='<h3>Ice-out records (MN only)</h3><p>MN DNR keeps ice-out records for about 650 Minnesota lakes. Each MN lake panel shows its latest, median, earliest and latest-ever ice-out. Turn on <b>MN ice-out reports</b> under Layers to see this year\'s reported lakes on the map.</p><p id="iceSummary" class="note"></p>';
  h+='<div class="links">'+linkBtn(LINKS.mnIceOut,'MN ice-out &amp; ice-in map')+linkBtn(LINKS.mnIceSafety,'MN ice safety')+linkBtn(LINKS.mnCheckIce,'How to check ice')+linkBtn(LINKS.ndIceSafety,'ND ice safety')+linkBtn(LINKS.ndIceFishing,'ND ice fishing info')+'</div>';
  openSheet(h,'full');
  loadIceOut().then(function(o){var n=o.res.filter(function(r){return r.ice_out_date;}).length;var el=$('#iceSummary');if(el)el.textContent='Live from MN DNR: ice-out reported for '+n.toLocaleString()+' lakes in '+o.year+'.';}).catch(function(){var el=$('#iceSummary');if(el)el.textContent='MN DNR ice-out service did not respond.';});
}
function showRegs(){
  var h='<h2>📘 Fishing regulations</h2>'+REG_NOTE;
  h+='<h3>Minnesota · 2026 regulations</h3><ul class="list"><li>License year runs Mar 1 – last day of Feb. A 2026-27 license is good through <b>Feb 28, 2027</b>.</li><li>2026 openers: <b>walleye/general fishing opener May 9, 2026</b>; muskellunge June 6, 2026; stream trout (statewide inland streams) Apr 11, 2026. The 2027 general opener is listed as May 15, 2027.</li><li>Free fishing: Take a Kid Ice Fishing Weekend <b>Jan 16–18, 2027</b>.</li><li>Lake-specific special and experimental regulations are listed on each MN lake panel (from LakeFinder).</li></ul>';
  h+='<p class="note">Statewide MN possession limits and season closing dates are in the booklet. This app doesn\'t repeat them. The DNR regulations page also lists a proposed walleye limit reduction.</p><div class="links">'+linkBtn(LINKS.mnRegsBooklet,'2026 MN regs booklet (PDF)',true)+linkBtn(LINKS.mnInland,'Inland seasons &amp; limits')+linkBtn(LINKS.mnBorderND,'MN–ND border waters')+linkBtn(LINKS.mnSeasons,'MN season dates')+'</div><p class="src">Sources: MN DNR Fishing seasons and Fishing regulations pages, checked '+DATA_DATE+'.</p>';
  h+='<h3>North Dakota · 2026–28 proclamation</h3><ul class="list"><li>Valid <b>Apr 1, 2026 – Mar 31, 2028</b>. License year runs Apr 1 – Mar 31.</li><li>Hook and line season is open all year (Apr 1 – Mar 31) in waters open to fishing, except listed exceptions (e.g., some National Wildlife Refuges).</li><li>Ice fishing: up to <b>4 poles</b> per angler (open water: 2). Tip-ups count as poles.</li><li>Resident free fishing days: <b>Dec 26–27, 2026</b>; June 5–6, 2027; Dec 26–27, 2027.</li></ul>';
  h+='<table><tr><th>Statewide daily / possession</th><th>Daily</th><th>Poss.</th></tr><tr><td>Walleye, sauger, saugeye (combined)</td><td>5</td><td>10</td></tr><tr><td>Northern pike</td><td>5</td><td>10</td></tr><tr><td>Largemouth + smallmouth bass</td><td>5</td><td>10</td></tr><tr><td>Salmon</td><td>5</td><td>10</td></tr><tr><td>Trout (combined)</td><td>3</td><td>6</td></tr><tr><td>Muskellunge</td><td>1</td><td>1</td></tr><tr><td>Bluegill</td><td>10</td><td>20</td></tr><tr><td>Crappie</td><td>10</td><td>20</td></tr><tr><td>Burbot</td><td>10</td><td>20</td></tr><tr><td>Yellow perch</td><td>20</td><td>40</td></tr><tr><td>White bass</td><td>30</td><td>60</td></tr><tr><td>Channel catfish east of ND Hwy 1</td><td>5</td><td>5</td></tr><tr><td>Channel catfish west of ND Hwy 1</td><td>20</td><td>40</td></tr></table>';
  h+='<p class="note">Footnotes and section 4-2-2 of the proclamation add size limits and water-specific exceptions. Read them before keeping fish.</p><div class="links">'+linkBtn(LINKS.ndRegs,'ND 2026–28 fishing regulations',true)+'</div><p class="src">Source: ND Game &amp; Fish 2026–28 Fishing Proclamation, section 4-2-1, checked '+DATA_DATE+'.</p>';
  h+='<h3>About this app\'s data</h3><p class="note">Live: MN DNR bathymetry, ND Game &amp; Fish lake contours, MN LakeFinder, MN ice-out, ND lake status. Bundled ('+DATA_DATE+'): MN water accesses (3,025), ND fishing facilities, lake name index. Use the official sites for anything that matters.</p>';
  openSheet(h,'full');
}
$('#btnIce').onclick=showIce;
$('#btnRegs').onclick=showRegs;

/* ---------- PWA ---------- */
if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('sw.js').catch(function(){});});}
window.__lf={map:map,overlays:overlays,openLake:openLake,getLakes:function(){return LAKES;},dataReady:dataReady};
})();
