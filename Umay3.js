{/* <script id="akut-env-script"> */}
(function(){
  const TZ = "Europe/Istanbul";
  const TTL_MIN = 10;
  const ROUND = 5;
  const CELL_DEC = 3;
  const STORE_PREFIX = "akut_env_cache_v1";
  const FETCH_TIMEOUT_MS = 5000;
  const GEOCODE_TIMEOUT_MS = 3000;
 /* const REVERSE_PROVIDER = 'openmeteo';Err-Mcs01 hata var o sebele kaldırdım*/
  const REVERSE_PROVIDER = 'none';

  function log(){ try{ console.log.apply(console, ["[AKUT/ENV]"].concat(Array.from(arguments))); }catch(_){} }
  function warn(){ try{ console.warn.apply(console, ["[AKUT/ENV]"].concat(Array.from(arguments))); }catch(_){} }

  function round(n, d=ROUND){ const p=Math.pow(10,d); return Math.round(n*p)/p; }
  function cellCoord(n, dec=CELL_DEC){ const p=Math.pow(10,dec); return Math.round(n*p)/p; }
  function toBucket(ts=Date.now(),minutes=TTL_MIN){ const m=minutes*60*1000; return Math.floor(ts/m); }
  function cacheKey(lat,lon,fields="all"){
    return `${STORE_PREFIX}:${cellCoord(lat).toFixed(CELL_DEC)},${cellCoord(lon).toFixed(CELL_DEC)}:${toBucket()}:${fields}`;
  }
  function saveCache(key,obj){ try{ localStorage.setItem(key, JSON.stringify({saved_at:Date.now(),obj})); }catch(e){ warn("cache save fail",e); } }
  function readCache(key){ try{ const raw=localStorage.getItem(key); if(!raw) return null; return JSON.parse(raw).obj; }catch(e){ return null; } }
  function toast(msg,ms=1800){ const el=document.createElement('div'); el.className='akut-toast'; el.textContent=msg; document.body.appendChild(el); setTimeout(()=>el.remove(),ms); }

  function formatUV(u){
    if (u==null || isNaN(u)) return {text:"–", badge:""};
    const v = Math.round(Number(u)*10)/10;
    let label="Düşük";
    if(v>=3&&v<=5)label="Orta"; else if(v>=6&&v<=7)label="Yüksek"; else if(v>=8&&v<=10)label="Çok Yüksek"; else if(v>=11)label="Aşırı";
    return {text:String(v),badge:label};
  }

  function getTzOffsetString(){
    try{
      const d = new Date();
      const offsetMin = -d.getTimezoneOffset();
      const sign = offsetMin>=0?'+':'-';
      const hh = String(Math.floor(Math.abs(offsetMin)/60)).padStart(2,'0');
      const mm = String(Math.abs(offsetMin)%60).padStart(2,'0');
      return `${sign}${hh}:${mm}`;
    }catch(e){ return "+03:00"; }
  }

  async function fetchEnvPrimary(lat, lon){
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.searchParams.set("latitude", lat);
    url.searchParams.set("longitude", lon);
    url.searchParams.set("current_weather", "true");
    url.searchParams.set("hourly", "temperature_2m,precipitation,rain,snowfall,uv_index,wind_speed_10m");
    url.searchParams.set("timezone", TZ);

    const controller = new AbortController();
    const t = setTimeout(()=>controller.abort(), FETCH_TIMEOUT_MS);
    log("fetch (primary) =>", url.toString());
    try{
      const res = await fetch(url.toString(), { signal: controller.signal });
      clearTimeout(t);
      if(!res.ok) throw new Error("primary_http_"+res.status);
      const j = await res.json();
      log("primary ok");

      const times = (j.hourly && j.hourly.time) || [];
      let idx = -1;
      if (times.length){
        const now = new Date();
        const yyyy = now.getFullYear();
        const mm = String(now.getMonth()+1).padStart(2,'0');
        const dd = String(now.getDate()).padStart(2,'0');
        const hh = String(now.getHours()).padStart(2,'0');
        const needle = `${yyyy}-${mm}-${dd}T${hh}:00`;
        idx = times.indexOf(needle);
        if(idx === -1){
          let best=0, bestDiff=Infinity;
          for(let i=0;i<times.length;i++){
            const diff=Math.abs(new Date(times[i]).getTime()-now.getTime());
            if(diff<bestDiff){ bestDiff=diff; best=i; }
          }
          idx = best;
        }
      }
      const pick = (arr,def=null)=> (Array.isArray(arr)&&arr.length&&idx>=0 ? arr[idx] : def);
      const cw = j.current_weather || {};
      const elevation_m = j.elevation ?? null;

      const out = {
        coord:{lat:Number(lat), lon:Number(lon)},
        elevation_m,
        obs_time: new Date().toISOString().replace('Z', getTzOffsetString()),
        wx:{
          wind_kmh: Number(cw.windspeed ?? pick(j.hourly?.wind_speed_10m)),
          rain_mm_h: Number(pick(j.hourly?.precipitation ?? j.hourly?.rain, 0)),
          snow_cm_h: Number(pick(j.hourly?.snowfall, 0))/10,
          temp_c: Number(cw.temperature ?? pick(j.hourly?.temperature_2m)),
          uv_index: Number(pick(j.hourly?.uv_index, 0)),
          fire: { fwi:null, class:"unavailable" }
        },
        source:{ primary:"open-meteo", fallback_used:false }
      };
      return out;
    }catch(e){
      clearTimeout(t);
      warn("primary failed", e);
      throw e;
    }
  }

  async function getEnv(lat, lon, fields="all"){
    const key = cacheKey(lat, lon, fields);
    const cached = readCache(key);
    if(cached){ log("cache hit", key); return { data: cached, fromCache: true }; }
    try{
      const data = await fetchEnvPrimary(lat, lon);
      saveCache(key, data);
      return { data, fromCache: false };
    }catch(e){
      const prefix = key.split(':').slice(0,2).join(':');
      for(let i=0;i<localStorage.length;i++){
        const k = localStorage.key(i);
        if(k && k.startsWith(prefix)){
          const obj = readCache(k);
          if(obj){ warn("degraded: using older cache", k); return { data: obj, fromCache: true, degraded: true }; }
        }
      }
      throw e;
    }
  }

  async function reverseNameOpenMeteo(lat, lon){
    const url = new URL("https://geocoding-api.open-meteo.com/v1/reverse");
    url.searchParams.set("latitude", lat);
    url.searchParams.set("longitude", lon);
    url.searchParams.set("language", "tr");
    url.searchParams.set("format", "json");
    const controller = new AbortController();
    const t = setTimeout(()=>controller.abort(), GEOCODE_TIMEOUT_MS);
    try{
      const res = await fetch(url.toString(), { signal: controller.signal });
      clearTimeout(t);
      if(!res.ok) throw new Error("geocode_http_"+res.status);
      const j = await res.json();
      const r = (j && j.results && j.results[0]) || null;
      if(!r) return null;
      const parts = [r.name, r.admin2 || r.admin1, r.country_code === 'TR' ? '' : r.country];
      return parts.filter(Boolean).join(', ').replace(/,\s*$/, '');
    }catch(e){
      warn("reverse geocode failed", e);
      return null;
    }
  }

  async function updatePlaceNameAsync(lat, lon, elev){
    if(REVERSE_PROVIDER === 'none') return;
    const name = await reverseNameOpenMeteo(lat, lon);
    if(!name) return;
    const placeText = document.getElementById('placeText');
    if(!placeText) return;
    const base = elev != null ? `${Math.round(elev)} m` : '';
    placeText.textContent = `📍 ${name}${base ? " — "+base : ""}`;
  }

  function updateWxBar(data, degraded=false){
    const bar = document.getElementById('wxbar');
    if(!bar){ warn("wxbar not found"); return; }
    bar.classList.remove('akut-degraded','akut-error');
    if(degraded) bar.classList.add('akut-degraded');
    function setTxt(id, txt){ const el=document.getElementById(id); if(el) el.textContent = txt; }
    setTxt('wxWind', Number.isFinite(data.wx.wind_kmh) ? Math.round(data.wx.wind_kmh)+" km/sa" : "–");
    setTxt('wxRain', Number.isFinite(data.wx.rain_mm_h) ? (Math.round(data.wx.rain_mm_h*10)/10)+" mm" : "–");
    setTxt('wxSnow', Number.isFinite(data.wx.snow_cm_h) ? (Math.round(data.wx.snow_cm_h*10)/10)+" cm" : "–");
    setTxt('wxTemp', Number.isFinite(data.wx.temp_c) ? Math.round(data.wx.temp_c)+" °C" : "–");
    const uv = formatUV(data.wx.uv_index);
    setTxt('wxUV', uv.text + (uv.badge ? " ("+uv.badge+")" : ""));
    setTxt('wxFire', data.wx.fire?.class === 'unavailable' ? 'FWI yok' : (data.wx.fire?.class || '–'));
    const placeText = document.getElementById('placeText');
    if(placeText){
      const lat = round(data.coord.lat);
      const lon = round(data.coord.lon);
      if (data.elevation_m != null) placeText.textContent = `${lat}, ${lon} — ${Math.round(data.elevation_m)} m`;
      else placeText.textContent = `${lat}, ${lon}`;
      updatePlaceNameAsync(data.coord.lat, data.coord.lon, data.elevation_m);
    }
  }

  function closeExistingPopovers(){ document.querySelectorAll('.akut-env-pop').forEach(el=>el.remove()); }
  function createPopover(x,y,title="Personel",skeleton=true){
    closeExistingPopovers();
    const div=document.createElement('div');
    div.className='akut-env-pop'; div.setAttribute('role','dialog');
    div.innerHTML = `
      <button class="akut-close" aria-label="Kapat">×</button>
      <h4>${title}</h4>
      <div class="akut-env-meta" id="akut-meta">Koordinat: <span id="akut-lat">–</span>, <span id="akut-lon">–</span> • Rakım: <span id="akut-elev">–</span></div>
      <div class="akut-grid">
        <div>🌬️</div><div>Rüzgâr</div><div id="akut-wind" class="${skeleton?'akut-skeleton':''}" style="min-width:80px;">${skeleton?'&nbsp;':''}</div>
        <div>🌧️</div><div>Yağış</div><div id="akut-rain" class="${skeleton?'akut-skeleton':''}" style="min-width:80px;">${skeleton?'&nbsp;':''}</div>
        <div>❄️</div><div>Kar</div><div id="akut-snow" class="${skeleton?'akut-skeleton':''}" style="min-width:80px;">${skeleton?'&nbsp;':''}</div>
        <div>🌡️</div><div>Sıcaklık</div><div id="akut-temp" class="${skeleton?'akut-skeleton':''}" style="min-width:80px;">${skeleton?'&nbsp;':''}</div>
        <div>☀️</div><div>UV</div><div id="akut-uv" class="${skeleton?'akut-skeleton':''}" style="min-width:80px;">${skeleton?'&nbsp;':''}</div>
        <div>🔥</div><div>Yangın</div><div id="akut-fire" class="${skeleton?'akut-skeleton':''}" style="min-width:80px;">${skeleton?'&nbsp;':''}</div>
      </div>
      <div class="akut-env-meta" id="akut-stamp">Son güncelleme: –</div>`;
    document.body.appendChild(div);
    const rect=div.getBoundingClientRect();
    const left=Math.max(6, Math.min(x, window.scrollX+window.innerWidth-rect.width-6));
    const top=Math.max(6, Math.min(y, window.scrollY+window.innerHeight-rect.height-6));
    div.style.left=left+"px"; div.style.top=top+"px";
    div.querySelector('.akut-close')?.addEventListener('click', ()=>div.remove());
    setTimeout(()=>{
      function onEsc(ev){ if(ev.key==='Escape'){ div.remove(); window.removeEventListener('keydown', onEsc, true);} }
      window.addEventListener('keydown', onEsc, true);
    },0);
    return div;
  }
  function positionNearElement(el, pop){
    const r = el.getBoundingClientRect();
    const x = window.scrollX + r.left + r.width + 8;
    const y = window.scrollY + r.top + r.height/2 - (pop.offsetHeight/2);
    pop.style.left = Math.min(x, window.scrollX + window.innerWidth - pop.offsetWidth - 6) + "px";
    pop.style.top  = Math.max(6, Math.min(y, window.scrollY + window.innerHeight - pop.offsetHeight - 6)) + "px";
  }

  async function openEnvPopoverFor(el, lat, lon, title){
    const pop = createPopover( (window.scrollX + el.getBoundingClientRect().left + el.offsetWidth/2),
                               (window.scrollY + el.getBoundingClientRect().top + el.offsetHeight/2),
                               title||"Personel", true);
    positionNearElement(el, pop);
    pop.querySelector('#akut-lat').textContent = round(lat).toFixed(ROUND);
    pop.querySelector('#akut-lon').textContent = round(lon).toFixed(ROUND);
    try{
      const { data, fromCache, degraded } = await getEnv(lat, lon);
      updateWxBar(data, !!degraded);
      pop.querySelector('#akut-elev').textContent = data.elevation_m!=null ? Math.round(data.elevation_m)+" m" : "–";
      ['wind','rain','snow','temp','uv','fire'].forEach(k=> pop.querySelector('#akut-'+k).classList.remove('akut-skeleton'));
      pop.querySelector('#akut-wind').textContent = Number.isFinite(data.wx.wind_kmh)? Math.round(data.wx.wind_kmh)+" km/sa" : "–";
      pop.querySelector('#akut-rain').textContent = Number.isFinite(data.wx.rain_mm_h)? (Math.round(data.wx.rain_mm_h*10)/10)+" mm" : "–";
      pop.querySelector('#akut-snow').textContent = Number.isFinite(data.wx.snow_cm_h)? (Math.round(data.wx.snow_cm_h*10)/10)+" cm" : "–";
      pop.querySelector('#akut-temp').textContent = Number.isFinite(data.wx.temp_c)? Math.round(data.wx.temp_c)+" °C" : "–";
      const uv = formatUV(data.wx.uv_index);
      pop.querySelector('#akut-uv').textContent = uv.text + (uv.badge ? " ("+uv.badge+")" : "");
      pop.querySelector('#akut-fire').textContent = data.wx.fire?.class === 'unavailable' ? "FWI yok" : (data.wx.fire?.class || "–");
      pop.querySelector('#akut-stamp').textContent = "Son güncelleme: " + new Date().toLocaleTimeString('tr-TR', { hour:'2-digit', minute:'2-digit' })
        + (fromCache ? " (önbellek)" : (degraded ? " (degrade)" : ""));
    }catch(e){
      warn("env popover failed", e);
      pop.querySelector('#akut-stamp').textContent = "Veri alınamadı (ağ/servis)";
      document.getElementById('wxbar')?.classList.add('akut-error');
    }
  }

  document.addEventListener('contextmenu', function(ev){
    const person = ev.target?.closest?.('[data-role="personel"]');
    const metaPressed = ev.ctrlKey || ev.metaKey;
    if(person && metaPressed){
      ev.preventDefault();
      const lat = parseFloat(person.getAttribute('data-lat'));
      const lon = parseFloat(person.getAttribute('data-lon'));
      const title = person.getAttribute('data-title') || "Personel";
      if(Number.isFinite(lat) && Number.isFinite(lon)) openEnvPopoverFor(person, lat, lon, title);
      else toast('Koordinat bulunamadı (data-lat / data-lon).');
    }
  }, true);

  document.addEventListener('keydown', function(ev){
    if(!(ev.ctrlKey||ev.metaKey) || ev.key!=='Enter') return;
    const el = document.activeElement;
    if(el?.matches?.('[data-role="personel"]')){
      ev.preventDefault();
      const lat = parseFloat(el.getAttribute('data-lat'));
      const lon = parseFloat(el.getAttribute('data-lon'));
      const title = el.getAttribute('data-title') || "Personel";
      if(Number.isFinite(lat) && Number.isFinite(lon)) openEnvPopoverFor(el, lat, lon, title);
      else toast('Koordinat bulunamadı (data-lat / data-lon).');
    }
  }, true);

  window.addEventListener('akut:updateWxForCoord', async (ev)=>{
    const { lat, lon } = ev.detail || {};
    if(!Number.isFinite(lat)||!Number.isFinite(lon)) return;
    try{ const { data, degraded } = await getEnv(lat, lon); updateWxBar(data, !!degraded); }
    catch(e){ warn("updateWxForCoord failed", e); document.getElementById('wxbar')?.classList.add('akut-error'); }
  });

  window.addEventListener('DOMContentLoaded', ()=>{
    try{
      if(!document.querySelector('[data-role="personel"]')){
        const m=document.createElement('button');
        m.textContent='👷 Test Personel';
        m.setAttribute('data-role','personel');
        m.setAttribute('data-title','Test Personel');
        m.setAttribute('data-lat','41.0082');
        m.setAttribute('data-lon','28.9784');
        m.style.position='fixed'; m.style.left='20px'; m.style.top='160px';
        m.style.padding='8px 10px'; m.style.borderRadius='10px';
        m.style.border='1px solid rgba(0,0,0,.2)'; m.style.background='#fff';
        m.style.cursor='context-menu'; m.title='Ctrl + Sağ tık'; m.tabIndex=2;
        document.body.appendChild(m);
      }
      const tb=document.createElement('div');
      tb.id='akut-demo-tools';
      tb.innerHTML='<b>ENV Test</b> • İstanbul<br><button id="akut-demo-wx">wxbar güncelle</button><button id="akut-demo-pop">popover aç</button>';
      document.body.appendChild(tb);
      document.getElementById('akut-demo-wx').addEventListener('click', ()=>{
        window.dispatchEvent(new CustomEvent('akut:updateWxForCoord', { detail: { lat: 41.0082, lon: 28.9784 } }));
      });
      document.getElementById('akut-demo-pop').addEventListener('click', ()=>{
        const el=document.querySelector('[data-role="personel"]');
        if(el) openEnvPopoverFor(el, parseFloat(el.getAttribute('data-lat')), parseFloat(el.getAttribute('data-lon')), el.getAttribute('data-title'));
      });
      log("Demo tools ready");
    }catch(e){ warn("demo init failed", e); }
  });
}
)();
{/* </script> */}