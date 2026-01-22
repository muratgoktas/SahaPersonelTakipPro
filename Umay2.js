//  <script>
        /* === yardımcılar & saat === */
        const map = new maplibregl.Map({ container: 'map', center: [29.04, 40.772], zoom: 12.2, pitch: 0, bearing: 0, style: { version: 8, glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf', sources: {}, layers: [], localIdeographFontFamily: '"Apple LiSung", serif' } });
        const OSM = 'https://a.tile.openstreetmap.org/{z}/{x}/{y}.png';
        const ESRI = 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
        const OTM = 'https://a.tile.opentopomap.org/{z}/{x}/{y}.png';
        const TERRARIUM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
        const OSRM_CAR = 'https://router.project-osrm.org/route/v1/driving';
        const OSRM_FOOT = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot';
        const OSRM_MATCH = 'https://router.project-osrm.org/match/v1/driving';
        const byId = id => document.getElementById(id);
        const fc = () => ({ type: 'FeatureCollection', features: [] });
        const isNum = x => Number.isFinite(x);
        const deg2rad = d => d * Math.PI / 180;
        const uid = (p = 'poly_') => p + Math.random().toString(36).slice(2, 10);
        const toast = msg => { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; byId('toasts').appendChild(t); setTimeout(() => { t.style.opacity = .0; t.style.transition = 'opacity .4s'; setTimeout(() => t.remove(), 400); }, 2200); };
        const nowFmt = () => { const d = new Date(), hh = String(d.getHours()).padStart(2, '0'), mm = String(d.getMinutes()).padStart(2, '0'); return `${hh}:${mm}`; };
        const norm = s => (s || '').toString().toLowerCase().replace(/\s+/g, '');
        const clamp = (a, b, x) => Math.max(a, Math.min(b, x));
        const now = new Date();
        byId('today').textContent = now.toLocaleDateString('tr-TR', { day: '2-digit', month: 'long', year: 'numeric' });
        setInterval(() => byId('clock').textContent = nowFmt(), 1000);

        /* Map tanıtımı */
        
       ////////  window.map = map; // başka dosyalar için güvenli global
        /* Map tanıtımı sonu */
        /* is there any quersk-label ? */
        function styleLayerSafe(id, fn) {
  if (map.getLayer(id)) return fn();
  // stil yüklenmesini bekle
  map.once('idle', () => { if (map.getLayer(id)) fn(); });
}

// kullanım:
styleLayerSafe('quakes-label', () => {
  map.setPaintProperty('quakes-label', 'text-color', '#222');
});

        /* ------------ quersk-label control finish -------*/
        /* === harita === */
      
        map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
        map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }));

        /* veri kapları */
        const drawings = { flags: fc(), lines: fc(), polys: fc(), labels: fc() };
        const teams = fc(), trails = fc();
        let selectedPolyId = null, _selectedTeam = null, meWatchId = null, ws = null, wsUrl = null, routeData = fc(), routeSteps = [], announced = new Set(), pre700 = new Set(), pre250 = new Set();
        let routeDest = null, routeModeUsed = 'car', offRouteSince = null, mapMatchOn = false;
        const PALETTE = ['#00e0ff', '#f97316', '#22c55e', '#a855f7', '#ef4444', '#14b8a6', '#eab308', '#fb7185'];
        let overlayAlpha = 0.95;

        /* === deprem durumu === */
        const quakes = fc(); let quakeTurkeyOnly = true; let quakeWindow = 'hour'; // 'hour' | 'day'

        /* === UI durumu (paneller & görünüm) === */
        const uiKey = 'akut:ui';
        let panelState = {
            dashCard: false, infoCard: true, riskCard: true, ecoCard: false, quakesCard: true, teamsCard: true, msgCard: true
        };
        let uiGroups = { topbar: true, right: true, tools: false, draw: false, dock: true, hud: true };
        let mapOnly = false, savedUiGroups = null;

        function saveUI() { localStorage.setItem(uiKey, JSON.stringify({ panelState, uiGroups })); }
        function loadUI() {
            try {
                const j = JSON.parse(localStorage.getItem(uiKey) || '{}');
                if (j.panelState) panelState = { ...panelState, ...j.panelState };
                if (j.uiGroups) uiGroups = { ...uiGroups, ...j.uiGroups };
            } catch { }
        }
        function applyUI() {
            // kartlar
            Object.entries(panelState).forEach(([id, show]) => setCardVisible(id, !!show, false));
            // gruplar
            byId('topbar').style.display = uiGroups.topbar ? 'flex' : 'none';
            byId('rightPanel').style.display = uiGroups.right ? 'flex' : 'none';
            byId('toolsCol').style.display = uiGroups.tools ? 'flex' : 'none';
            byId('drawPanel').style.display = uiGroups.draw ? 'flex' : 'none';
            byId('dock').style.display = uiGroups.dock ? 'flex' : 'none';
            byId('hud').style.display = uiGroups.hud ? 'flex' : 'none';
            // menü butonlarını işaretle
            refreshPanelButtons();
        }
        function setCardVisible(id, show, persist = true) {
            const el = byId(id); if (!el) return;
            el.style.display = show ? 'block' : 'none';
            panelState[id] = !!show;
            if (persist) saveUI();
        }
        function toggleCard(id) { setCardVisible(id, !(panelState[id] ?? false)); }
        function refreshPanelButtons() {
            // quickmenu içinde aktif kartları vurgula
            document.querySelectorAll('#panelToggles [data-card]').forEach(btn => {
                const id = btn.getAttribute('data-card'); const on = !!panelState[id];
                btn.style.background = on ? 'rgba(255,255,255,.32)' : 'rgba(255,255,255,.18)';
                btn.style.borderColor = on ? 'rgba(255,255,255,.6)' : 'var(--stroke)';
            });
        }

        /* === Menüler === */
        const qm = byId('quickMenu');
        byId('btnMenu').onclick = (e) => { e.stopPropagation(); qm.style.display = (qm.style.display === 'none' ? 'block' : 'none'); };
        byId('fabMenu').onclick = (e) => { e.stopPropagation(); qm.style.display = 'block'; };
        document.addEventListener('click', (e) => { if (!qm.contains(e.target) && e.target !== byId('btnMenu') && e.target !== byId('fabMenu')) qm.style.display = 'none'; });
     
        qm.addEventListener('click', (e) => {
            const btn = e.target.closest('button'); if (!btn) return;
            const act = btn.dataset.act, base = btn.dataset.base, card = btn.dataset.card;
            if (base) { showBase(base); qm.style.display = 'none'; return; }
            if (card) { toggleCard(card); return; }
            if (act === 'toggle-right') { uiGroups.right = !uiGroups.right; applyUI(); saveUI(); }
            if (act === 'toggle-tools') { uiGroups.tools = !uiGroups.tools; applyUI(); saveUI(); }
            if (act === 'toggle-draw') { uiGroups.draw = !uiGroups.draw; applyUI(); saveUI(); }
            if (act === 'open-info') { setCardVisible('infoCard', true); uiGroups.right = true; applyUI(); }
            if (act === 'toggle-3d') byId('btn3D')?.click();
            if (act === 'focus-teams') focusAllTeams();
            if (act === 'route-me-target') routeFromMeToTarget();
            if (act === 'toggle-match') { mapMatchOn = !mapMatchOn; toast(`Yol eşleme: ${mapMatchOn ? 'Açık' : 'Kapalı'}`); }
            if (act === 'tts-repeat') { ttsRepeat(); }
            if (act === 'toggle-quake-tr') { quakeTurkeyOnly = !quakeTurkeyOnly; toast(`Deprem TR filtre: ${quakeTurkeyOnly ? 'Açık' : 'Kapalı'}`); renderQuakeList(); setData('quakes', quakes); }
            if (act === 'toggle-quake-window') { quakeWindow = (quakeWindow === 'hour' ? 'day' : 'hour'); byId('quakeHdr').textContent = quakeWindow === 'hour' ? ' (son 1 saat)' : ' (son 24 saat)'; fetchQuakes(true); }
            if (act === 'show-all-cards') { Object.keys(panelState).forEach(id => panelState[id] = true); applyUI(); saveUI(); }
            if (act === 'hide-all-cards') { Object.keys(panelState).forEach(id => panelState[id] = false); applyUI(); saveUI(); }
            if (act === 'map-only') { enterMapOnly(); }
            if (act === 'map-normal') { exitMapOnly(); }
            qm.style.display = 'none';
        });
        byId('overlayAlpha').addEventListener('input', (e) => { overlayAlpha = parseInt(e.target.value, 10) / 100; applyOverlayOpacity(); });

        /* Kart başlıklarındaki × ile kapat */
        document.addEventListener('click', (e) => {
            const close = e.target.closest('[data-close]'); if (close) { setCardVisible(close.dataset.close, false); return; }
            const hdr = e.target.closest('.card .hdr'); if (!hdr) return;
            if (hdr.querySelector('[data-close]')) { if (e.target.closest('[data-close]')) return; }
            const card = hdr.parentElement; const body = card.querySelector('.body');
            if (body) body.style.display = (body.style.display === 'none' ? 'block' : 'none');
        });

        /* Sadece Harita modu */
        function hide(el) { if (el) el.style.display = 'none'; }
        function show(el, disp) { if (el) el.style.display = disp || 'block'; }
        function enterMapOnly() {
            if (mapOnly) return;
            savedUiGroups = { ...uiGroups }; // geri yüklemek için sakla
            uiGroups = { topbar: false, right: false, tools: false, draw: false, dock: false, hud: false };
            applyUI(); saveUI();
            show(byId('fabMenu'), 'block'); mapOnly = true; toast('Sadece harita');
        }
        function exitMapOnly() {
            if (!mapOnly) return;
            if (savedUiGroups) { uiGroups = { ...savedUiGroups }; }
            applyUI(); saveUI();
            hide(byId('fabMenu')); mapOnly = false; toast('Normal görünüm');
        }

        /* === katman / geo kaynakları === */
        function addGeo(name, data) { if (map.getSource(name)) map.getSource(name).setData(data); else map.addSource(name, { type: 'geojson', data }); }
        function setData(name, data) { map.getSource(name)?.setData(data); }
        function syncDraw() { setData('flags', drawings.flags); setData('lines', drawings.lines); setData('polys', drawings.polys); setData('labels', drawings.labels); }
        function syncTeams() { setData('teams', teams); setData('trails', trails); }
        function applyOverlayOpacity() {
            const set = (id, prop, val) => { try { map.setPaintProperty(id, prop, val); } catch { } };
            set('polys', 'fill-opacity', overlayAlpha);
            set('lines', 'line-opacity', overlayAlpha);
            set('route-line', 'line-opacity', overlayAlpha);
            set('trails-line', 'line-opacity', overlayAlpha);
            set('quakes-pulse', 'circle-opacity', overlayAlpha * 0.26);
            set('quakes-dot', 'circle-opacity', overlayAlpha);
        }

        /* === base & 3D === */
        function showBase(k) {
            map.setLayoutProperty('layer-osm', 'visibility', k === 'osm' ? 'visible' : 'none');
            map.setLayoutProperty('layer-sat', 'visibility', k === 'sat' ? 'visible' : 'none');
            map.setLayoutProperty('layer-topo', 'visibility', k === 'topo' ? 'visible' : 'none');
        }
        let is3D = false;
        function toggle3D() {
            is3D = !is3D;
            if (is3D) { map.setTerrain({ source: 'dem', exaggeration: 1.5 }); map.easeTo({ pitch: 60, duration: 600 }); }
            else { map.setTerrain(null); map.easeTo({ pitch: 0, duration: 600 }); }
        }
        const btn3D = document.createElement('button'); btn3D.id = 'btn3D'; btn3D.style.display = 'none'; btn3D.onclick = toggle3D; document.body.appendChild(btn3D);
        byId('btnBaseCycle').onclick = () => { const vis = map.getLayoutProperty('layer-osm', 'visibility') !== 'none' ? 'osm' : map.getLayoutProperty('layer-sat', 'visibility') !== 'none' ? 'sat' : 'topo'; showBase(vis === 'osm' ? 'sat' : vis === 'sat' ? 'topo' : 'osm'); };

        /* === arama === */
        byId('btnQ').onclick = doSearch;
        byId('q').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } });
        async function doSearch() {
            const q = byId('q').value.trim(); if (!q) { toast('Arama terimi girin'); return; }
            const nq = norm(q); const t = teams.features.find(f => norm(f.properties.name).includes(nq));
            if (t) { uiGroups.right = true; applyUI(); map.easeTo({ center: t.geometry.coordinates, zoom: 16 }); _selectedTeam = t; showPlaceInfo(t.geometry.coordinates[0], t.geometry.coordinates[1]); return; }
            try {
                const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`;
                const j = await fetch(url, { headers: { 'Accept-Language': 'tr' } }).then(r => r.json());
                if (!j.length) { toast('Bulunamadı'); return; }
                const r = j[0], lon = parseFloat(r.lon), lat = parseFloat(r.lat);
                map.easeTo({ center: [lon, lat], zoom: 14 });
                drawings.flags.features.push({ type: 'Feature', properties: { name: (r.name || 'Hedef'), icon: '📍' }, geometry: { type: 'Point', coordinates: [lon, lat] } }); syncDraw(); showPlaceInfo(lon, lat);
            } catch { toast('Arama hatası'); }
        }

        /* === çizim === */
        let drawMode = null, drawing = null; const SNAP_PX = 12;
        document.getElementById('btnDraw').onclick = () => { uiGroups.draw = !uiGroups.draw; applyUI(); saveUI(); };
        document.querySelectorAll('#drawPanel .btn[data-draw]').forEach(b => b.addEventListener('click', () => setDrawMode(b.getAttribute('data-draw'))));
        byId('btnFlag').onclick = () => setDrawMode('flag');
        byId('btnFinish').onclick = finishDrawing;
        byId('btnSelDel').onclick = () => { if (!selectedPolyId) { toast('Seçili alan yok'); return; } const i = drawings.polys.features.findIndex(f => f.properties.id === selectedPolyId); if (i >= 0) { drawings.polys.features.splice(i, 1); selectedPolyId = null; syncDraw(); updateInfoCard(); byId('riskBody').textContent = 'Bir alan seçin ve “Analiz Et”e basın.'; toast('Seçili alan silindi'); } };
        byId('btnClearAll').onclick = () => { drawings.flags = fc(); drawings.lines = fc(); drawings.polys = fc(); drawings.labels = fc(); selectedPolyId = null; syncDraw(); setRoute(fc()); routeSteps = []; announced.clear(); pre700.clear(); pre250.clear(); updateInfoCard(); toast('Tüm çizimler temizlendi'); };

        function setDrawMode(m) { uiGroups.draw = true; applyUI(); saveUI(); drawMode = m; document.querySelectorAll('#drawPanel .btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-draw') === m)); toast('Mod: ' + m.toUpperCase()); }
        function mapClickHandler(lon, lat) {
            const pt = [lon, lat];
            if (drawMode === 'flag') { const name = prompt('Bayrak adı:', 'Bayrak'); drawings.flags.features.push({ type: 'Feature', properties: { name: name || 'Bayrak', icon: '🚩' }, geometry: { type: 'Point', coordinates: pt } }); syncDraw(); toast('Bayrak'); clearDrawMode(); return; }
            if (drawMode === 'text') { const text = prompt('Metin:', 'Etiket'); const color = prompt('Renk (hex)', '#ffffff'); drawings.labels.features.push({ type: 'Feature', properties: { text: text || 'Etiket', color: color || '#ffffff' }, geometry: { type: 'Point', coordinates: pt } }); syncDraw(); toast('📝 Etiket'); clearDrawMode(); return; }
            if (drawMode === 'polyline' || drawMode === 'polygon') {
                if (!drawing) drawing = { type: drawMode, coords: [pt] }; else {
                    const first = drawing.coords[0]; const p1 = map.project({ lng: first[0], lat: first[1] }), p2 = map.project({ lng: pt[0], lat: pt[1] });
                    const near = Math.hypot(p1.x - p2.x, p1.y - p2.y) <= SNAP_PX;
                    if (drawMode === 'polygon' && drawing.coords.length >= 3 && near) { drawing.coords.push(first); commitPoly(drawing.coords); drawing = null; updateInfoCard(); clearDrawMode(); return; }
                    else drawing.coords.push(pt);
                }
                preview(drawing.coords, drawMode === 'polygon'); return;
            }
            if (drawMode === 'rect' || drawMode === 'square') { if (!drawing) drawing = { type: drawMode, start: pt }; else { commitPoly(rectFrom(drawing.start, pt, drawMode === 'square')); drawing = null; updateInfoCard(); clearDrawMode(); } return; }
            if (drawMode === 'circle') { if (!drawing) drawing = { type: 'circle', start: pt }; else { const poly = circle(drawing.start, haversine(drawing.start, pt), 128).features[0].geometry.coordinates[0]; commitPoly(poly); drawing = null; updateInfoCard(); clearDrawMode(); } return; }
            showPlaceInfo(lon, lat);
        }
        function clearDrawMode() { drawMode = null; document.querySelectorAll('#drawPanel .btn').forEach(b => b.classList.remove('active')); preview([], false); previewPoly(null); }
        map.on('mousemove', e => { if (!drawing) return; const pt = [e.lngLat.lng, e.lngLat.lat]; if (drawing.type === 'polyline' || drawing.type === 'polygon') { const coords = [...drawing.coords, pt]; preview(coords, drawing.type === 'polygon'); } if (drawing.type === 'rect' || drawing.type === 'square') { previewPoly(rectFrom(drawing.start, pt, drawing.type === 'square')); } if (drawing.type === 'circle') { const poly = circle(drawing.start, haversine(drawing.start, pt), 128).features[0].geometry.coordinates[0]; previewPoly(poly); } });
        map.on('click', e => mapClickHandler(e.lngLat.lng, e.lngLat.lat));
        byId('btnDraw').onclick = () => { uiGroups.draw = !uiGroups.draw; applyUI(); saveUI(); };
        function finishDrawing() { if (!drawing) return; if (drawing.type === 'polyline') commitLine(drawing.coords); if (drawing.type === 'polygon') { const closed = closePoly(drawing.coords); commitPoly(closed); } drawing = null; preview([], false); previewPoly(null); updateInfoCard(); }
        function commitLine(coords) { drawings.lines.features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }); syncDraw(); }
        function rgba(hex, alpha = 0.18) { const m = hex.match(/^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i); if (!m) return `rgba(120,200,255,${alpha})`; const r = parseInt(m[1], 16), g = parseInt(m[2], 16), b = parseInt(m[3], 16); return `rgba(${r},${g},${b},${alpha})`; }
        function commitPoly(coords) { const id = uid(); const a = parseInt(byId('fillAlpha').value, 10) / 100; const fill = rgba(byId('fillColor').value, a); drawings.polys.features.forEach(f => f.properties.selected = false); const feat = { type: 'Feature', properties: { id, selected: true, fill }, geometry: { type: 'Polygon', coordinates: [coords] } }; drawings.polys.features.push(feat); selectedPolyId = id; syncDraw(); zoomToSelected(); }
        function selectPolygon(id) { drawings.polys.features.forEach(f => f.properties.selected = (f.properties.id === id)); selectedPolyId = id; syncDraw(); zoomToSelected(); updateInfoCard(); }
        function preview(coords = [], asPoly = false) { const id = 'preview'; const data = coords.length ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: asPoly ? 'Polygon' : 'LineString', coordinates: asPoly ? [coords] : coords } }] } : fc(); addGeo(id, data); if (!map.getLayer(id)) map.addLayer({ id, type: 'line', source: id, paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [2, 2] } }); }
        function previewPoly(coords) { const id = 'previewPoly'; const data = coords ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [coords] } }] } : fc(); addGeo(id, data); if (!map.getLayer(id)) map.addLayer({ id, type: 'fill', source: id, paint: { 'fill-color': 'rgba(255,255,255,.10)', 'fill-outline-color': '#fff' } }); }
        function rectFrom(a, b, square = false) { let [x1, y1] = a, [x2, y2] = b; if (square) { const dx = Math.abs(x2 - x1), dy = Math.abs(y2 - y1), d = Math.min(dx, dy); x2 = x2 > x1 ? x1 + d : x1 - d; y2 = y2 > y1 ? y1 + d : y1 - d; } return [[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]; }
        function closePoly(c) { if (c.length < 3) return c; const [fx, fy] = c[0], [lx, ly] = c[c.length - 1]; if (fx !== lx || fy !== ly) c = [...c, c[0]]; return c; }
        function circle(center, r, steps = 128) { const [lon, lat] = center; const d2r = Math.PI / 180, r2d = 180 / Math.PI, earth = 6378137; const latR = r / earth * r2d, lonR = r / (earth * Math.cos(lat * d2r)) * r2d; const coords = []; for (let i = 0; i <= steps; i++) { const ang = i / steps * 2 * Math.PI; coords.push([lon + lonR * Math.cos(ang), lat + latR * Math.sin(ang)]); } return { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [coords] } }] }; }
        function haversine(a, b) { const toRad = v => v * Math.PI / 180, R = 6371000, dLat = toRad(b[1] - a[1]), dLon = toRad(b[0] - a[0]), lat1 = toRad(a[1]), lat2 = toRad(b[1]); const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
        function zoomToSelected() { const f = drawings.polys.features.find(x => x.properties.id === selectedPolyId); if (!f) return; const bb = turf.bbox(f); map.fitBounds([[bb[0], bb[1]], [bb[2], bb[3]]], { padding: 60, maxZoom: 18 }); }

        /* === DEM & info === */
        class ElevSampler {
            constructor() { this.cache = new Map(); } key(z, x, y) { return `${z}/${x}/${y}`; } async getTile(z, x, y) { const k = this.key(z, x, y); if (this.cache.has(k)) return this.cache.get(k); const img = new Image(); img.crossOrigin = 'anonymous'; const src = TERRARIUM.replace('{z}', z).replace('{x}', x).replace('{y}', y); const p = new Promise((res, rej) => { img.onload = () => res(img); img.onerror = rej; }); img.src = src; const im = await p; const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 256; const ctx = canvas.getContext('2d'); ctx.drawImage(im, 0, 0); const tile = { canvas, ctx }; this.cache.set(k, tile); return tile; }
            async elevationAt(lon, lat, z = 13) { const world = 256 * Math.pow(2, z); const x = (lon + 180) / 360 * world; const sinLat = Math.sin(lat * Math.PI / 180); const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * world; const tx = Math.floor(x / 256), ty = Math.floor(y / 256); const px = Math.floor(x - tx * 256), py = Math.floor(y - ty * 256); const tile = await this.getTile(z, tx, ty); const [r, g, b] = tile.ctx.getImageData(px, py, 1, 1).data; return (r * 256 + g + b / 256) - 32768; }
        }
        const elevSampler = new ElevSampler();
        async function sampleSlopeQuick(poly) {
            const bb = turf.bbox(poly), nx = 8, ny = 8;
            const dx = (bb[2] - bb[0]) / (nx - 1), dy = (bb[3] - bb[1]) / (ny - 1), latMid = (bb[1] + bb[3]) / 2;
            const dx_m = dx * Math.cos(deg2rad(latMid)) * 111320, dy_m = dy * 110540;
            const Z = Array.from({ length: ny }, () => Array(nx).fill(null)); let sum = 0, cnt = 0, zmax = -Infinity;
            const inside = (lon, lat) => turf.booleanPointInPolygon([lon, lat], poly);
            for (let iy = 0; iy < ny; iy++)for (let ix = 0; ix < nx; ix++) { const lon = bb[0] + dx * ix, lat = bb[1] + dy * iy; if (!inside(lon, lat)) continue; const z = await elevSampler.elevationAt(lon, lat, 13); Z[iy][ix] = z; sum += z; cnt++; zmax = Math.max(zmax, z); }
            const avgElev = cnt ? sum / cnt : 0;
            let slopeSum = 0, slopeCnt = 0, slopeMax = 0;
            for (let iy = 1; iy < ny - 1; iy++)for (let ix = 1; ix < nx - 1; ix++) { if ([Z[iy][ix], Z[iy][ix - 1], Z[iy][ix + 1], Z[iy - 1][ix], Z[iy + 1][ix]].some(v => v == null)) continue; const dzdx = (Z[iy][ix + 1] - Z[iy][ix - 1]) / (2 * dx_m); const dzdy = (Z[iy + 1][ix] - Z[iy - 1][ix]) / (2 * dy_m); const slope = Math.atan(Math.sqrt(dzdx * dzdx + dzdy * dzdy)) * 180 / Math.PI; slopeSum += slope; slopeCnt++; slopeMax = Math.max(slopeMax, slope); }
            return { avgElev, maxElev: (zmax === -Infinity ? 0 : zmax), avgSlope: slopeCnt ? slopeSum / slopeCnt : 0, maxSlope: slopeMax };
        }
        function updateInfoCard() {
            const el = byId('polyInfo'); const f = drawings.polys.features.find(x => x.properties.id === selectedPolyId);
            if (!f) { el.textContent = 'Henüz bir alan seçili değil.'; return; }
            const area_m2 = turf.area(f), peri_m = turf.length(turf.polygon(f.geometry.coordinates), { units: 'kilometers' }) * 1000, c = turf.centroid(f).geometry.coordinates;
            el.innerHTML = `<div><b>ID:</b> ${f.properties.id}</div>
                    <div><b>Alan:</b> ${(area_m2 / 1e6).toFixed(3)} km²</div>
                    <div><b>Çevre:</b> ${peri_m.toFixed(1)} m</div>
                    <div><b>Merkez:</b> Lon ${c[0].toFixed(5)} • Lat ${c[1].toFixed(5)}</div>
                    <div id="elevInfo" style="opacity:.95">Yükseklik & eğim örnekleniyor…</div>`;
            sampleSlopeQuick(f).then(({ avgElev, maxElev, avgSlope, maxSlope }) => {
                byId('elevInfo').innerHTML = `<b>Yükseklik:</b> ort. ${avgElev.toFixed(0)} m • maks ${maxElev.toFixed(0)} m<br><b>Eğim:</b> ort. ${avgSlope.toFixed(1)}° • maks ${maxSlope.toFixed(1)}°`;
            }).catch(() => byId('elevInfo').textContent = 'Yükseklik örneklenemedi');
        }

        /* === hava & dashboard === */
        let tempChart = null, rainChart = null;
        function setKPI(id, val, unit, barId, ratio, goodHigh = true) {
            byId(id).textContent = (val == null ? '–' : val + unit);
            const bar = byId(barId).firstElementChild; const w = Math.max(0, Math.min(100, Math.round(ratio * 100)));
            bar.style.width = w + '%'; bar.style.transition = 'width .6s ease';
            const bad = goodHigh ? (ratio > 0.75) : (ratio < 0.25);
            bar.style.background = bad ? 'rgba(226,60,60,.85)' : 'rgba(121,209,47,.85)';
        }
        async function fetchWeatherBar() {
            try {
                const c = map.getCenter(); const lat = c.lat, lon = c.lng;
                const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,is_day&hourly=temperature_2m,relative_humidity_2m,precipitation_probability,wind_speed_10m&past_hours=12&forecast_hours=6&timezone=auto`;
                const j = await fetch(url).then(r => r.json());
                const cur = j.current || {}, h = j.hourly || {};
                const wind = cur.wind_speed_10m, temp = cur.temperature_2m, pProb = Array.isArray(h.precipitation_probability) ? h.precipitation_probability[0] : null, hum = Array.isArray(h.relative_humidity_2m) ? h.relative_humidity_2m[0] : null;
                byId('wxWind').textContent = `Rüzgâr: ${isNum(wind) ? Math.round(wind) : '–'} km/s`;
                byId('wxRain').textContent = `Yağış: ${isNum(pProb) ? '%' + Math.round(pProb) : '–'}`;
                byId('wxSnow').textContent = `Kar: 0 mm`;
                byId('wxTemp').textContent = isNum(temp) ? `${Math.round(temp)}°C` : '–';
                byId('wxUV').textContent = cur.is_day ? 'Gün' : 'Gece';
                const fire = Math.max(0, Math.min(100, Math.round(((temp || 20) * 2) - ((pProb || 0) * 0.7))));
                byId('wxFire').textContent = `Yangın: %${fire}`;

                // Dashboard
                setKPI('kpiTemp', isNum(temp) ? Math.round(temp) : null, '°C', 'barTemp', ((temp ?? 20) + 10) / 50, false);
                setKPI('kpiWind', isNum(wind) ? Math.round(wind) : null, ' km/s', 'barWind', (wind ?? 0) / 60, true);
                setKPI('kpiRain', isNum(pProb) ? pProb : null, '%', 'barRain', (pProb ?? 0) / 100, true);
                setKPI('kpiHum', isNum(hum) ? hum : null, '%', 'barHum', (hum ?? 50) / 100, false);

                const labels = (h.time || []).map(t => t.slice(11, 16));
                const temps = h.temperature_2m || [], probs = h.precipitation_probability || [];
                if (!tempChart) {
                    tempChart = new Chart(byId('tempChart'), { type: 'line', data: { labels, datasets: [{ label: 'Sıcaklık (°C)', data: temps }] }, options: { responsive: true, animation: true, plugins: { legend: { display: true } } } });
                    rainChart = new Chart(byId('rainChart'), { type: 'line', data: { labels, datasets: [{ label: 'Yağış Olasılığı (%)', data: probs }] }, options: { responsive: true, animation: true, plugins: { legend: { display: true } }, scales: { y: { min: 0, max: 100 } } } });
                } else {
                    tempChart.data.labels = labels; tempChart.data.datasets[0].data = temps; tempChart.update('active');
                    rainChart.data.labels = labels; rainChart.data.datasets[0].data = probs; rainChart.update('active');
                }
            } catch { }
        }

        /* === mikro analiz (özet) === */
        let riskLiveOn = false, riskLiveTimer = null;
        byId('btnRisk').onclick = () => analyzeSelectedPolygon();
        byId('btnRiskLive').onclick = () => { riskLiveOn = !riskLiveOn; byId('btnRiskLive').textContent = riskLiveOn ? '⏸ Durdur' : '⚡ Canlı'; if (riskLiveOn) analyzeSelectedPolygon(); else { clearTimeout(riskLiveTimer); riskLiveTimer = null; } };
        function pctBadge(p) { let c = '#79d12f', lbl = 'Düşük'; if (p >= 66) { c = '#e23c3c'; lbl = 'Yüksek' } else if (p >= 33) { c = '#ffd047'; lbl = 'Orta' }; return `<span style="padding:2px 8px;border-radius:999px;border:1px solid ${c};background:${c}26">${lbl} %${p}</span>`; }
        function sparkBlocks(s) { if (!s || !s.length) return '–'; const ch = '▁▂▃▄▅▆▇█'; return s.map(v => ch[Math.max(0, Math.min(ch.length - 1, Math.round(v / 3)))]).join(' '); }
        async function analyzeSelectedPolygon() {
            const f = drawings.polys.features.find(x => x.properties.id === selectedPolyId); if (!f) { toast('Önce bir alan seçin'); return; }
            byId('riskBody').textContent = 'Analiz yapılıyor…';
            const topo = await sampleSlopeQuick(f);
            const packs = await samplePolyWeather(f); if (!packs.length) { byId('riskBody').innerHTML = '<i>Hava verisi alınamadı.</i>'; return; }
            const modelElevMed = median(packs.map(p => isNum(p.model_elev) ? p.model_elev : topo.avgElev)), lapse = 0.0065;
            const tempsCorr = packs.map(p => { const t = p.t_raw; if (!isNum(t)) return NaN; const base = isNum(p.model_elev) ? p.model_elev : modelElevMed; return t - lapse * (topo.avgElev - base) }).filter(isNum);
            const agg = {
                t: tempsCorr.length ? Math.round(median(tempsCorr)) : NaN,
                rh: Math.round(median(packs.map(p => isNum(p.rh) ? p.rh : 50).filter(isNum))),
                wind: Math.max(...packs.map(p => isNum(p.wind) ? p.wind : 0), 0),
                gust: Math.max(...packs.map(p => isNum(p.gust) ? p.gust : 0), 0),
                precip_now: Math.max(...packs.map(p => isNum(p.precip_now) ? p.precip_now : 0), 0),
                nowcast60_max: Math.max(...packs.map(p => isNum(p.nowcast60_max) ? p.nowcast60_max : 0), 0),
                snow_12h: Math.max(...packs.map(p => isNum(p.snow_12h) ? p.snow_12h : 0), 0),
                freeze_h: Math.round(median(packs.map(p => isNum(p.freeze_h) ? p.freeze_h : topo.avgElev + 500).filter(isNum))),
                cape: Math.max(...packs.map(p => isNum(p.cape) ? p.cape : 0), 0),
                lpi: Math.max(...packs.map(p => p.m15_lpi ? Math.max(...p.m15_lpi) : 0), 0),
                series: (packs.find(p => p.nowcast60_series)?.nowcast60_series) || []
            };
            const windDisplay = agg.wind > 0 ? agg.wind : agg.gust;
            const floodPct = Math.max(0, Math.min(100, Math.round((agg.nowcast60_max * 6 + (agg.precip_now * 18)) * (1 - Math.min(1, topo.avgSlope / 10)))));
            const fallPct = Math.max(0, Math.min(100, Math.round((topo.maxSlope / 60) * 100)));
            const avPct = Math.max(0, Math.min(100, Math.round(((topo.maxSlope >= 28 && topo.maxSlope <= 45 ? 40 : 0) + (agg.snow_12h * 4) + (agg.gust >= 60 ? 20 : 0) + (isNum(agg.t) && agg.t <= 0 ? 10 : 0)))));
            const ltPct = Math.max(0, Math.min(100, Math.round((agg.lpi * 40) + (agg.cape / 25))));
            const icePct = Math.max(0, Math.min(100, ((agg.freeze_h - topo.avgElev) < 200 && (agg.precip_now > 0)) ? 60 : 10));
            const dry = Math.max(0, 100 - (agg.rh || 50)) + Math.max(0, (agg.t || 20) - 20) * 2;
            const firePct = Math.max(0, Math.min(100, Math.round(0.5 * dry + 0.3 * (windDisplay || 0) - 8 * (agg.precip_now || 0))));
            byId('riskBody').innerHTML = `<div style="display:grid; grid-template-columns:1fr auto; gap:6px; align-items:center">
                      <div>🌡️ Sıcaklık (düzeltilmiş)</div><div><b>${isNum(agg.t) ? agg.t : '–'}°C</b></div>
                      <div>💧 Nem</div><div>${isNum(agg.rh) ? agg.rh : '–'}%</div>
                      <div>💨 Rüzgâr / Ani</div><div>${isNum(windDisplay) ? Math.round(windDisplay) : '–'} km/s / <b>${isNum(agg.gust) ? Math.round(agg.gust) : '–'}</b></div>
                      <div>🌧️ Yağış (şimdi)</div><div>${isNum(agg.precip_now) ? agg.precip_now.toFixed(1) : '–'} mm/saat</div>
                      <div>❄️ Son 12 saatte kar</div><div>${isNum(agg.snow_12h) ? agg.snow_12h.toFixed(1) : '–'} mm</div>
                      <div>🧊 Donma seviyesi</div><div>${isNum(agg.freeze_h) ? agg.freeze_h : '–'} m</div>
                      <div>⚡ CAPE / LPI</div><div>${isNum(agg.cape) ? Math.round(agg.cape) : '–'} / ${isNum(agg.lpi) ? agg.lpi.toFixed(2) : '–'}</div>
                    </div>
                    <div style="margin:8px 0; font-family:ui-monospace; opacity:.9">⏱ 60 dk nowcast: ${sparkBlocks(agg.series)}</div>
                    <hr style="border-color:rgba(255,255,255,.2)">
                    <div style="display:grid; grid-template-columns:1fr auto; gap:6px; align-items:center">
                      <div>🌊 Sel riski</div><div>${pctBadge(floodPct)}</div>
                      <div>🧗 Düşme</div><div>${pctBadge(fallPct)}</div>
                      <div>🏔️ Çığ riski</div><div>${pctBadge(avPct)}</div>
                      <div>⚡ Yıldırım riski</div><div>${pctBadge(ltPct)}</div>
                      <div>❄️ Buzlanma</div><div>${pctBadge(icePct)}</div>
                      <div>🔥 Yangın riski</div><div>${pctBadge(firePct)}</div>
                    </div>`;
            if (riskLiveOn) { clearTimeout(riskLiveTimer); riskLiveTimer = setTimeout(analyzeSelectedPolygon, 120000); }
            toast('Mikro analiz güncellendi');
        }
        function median(a) { if (!a.length) return NaN; const s = a.slice().sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
        async function fetchMicroWeather(lon, lat) {
            const base = 'https://api.open-meteo.com/v1/forecast';
            const current = ['temperature_2m', 'relative_humidity_2m', 'wind_speed_10m', 'wind_gusts_10m', 'precipitation', 'snowfall', 'uv_index'].join(',');
            const m15 = ['precipitation', 'freezing_level_height', 'cape', 'lightning_potential_index'].join(',');
            const hourly = ['temperature_2m', 'relative_humidity_2m', 'wind_speed_10m', 'wind_gusts_10m', 'precipitation', 'snowfall', 'freezing_level_height', 'cape'].join(',');
            const url = `${base}?latitude=${lat}&longitude=${lon}&timezone=auto&current=${current}&minutely_15=${m15}&forecast_minutely_15=8&hourly=${hourly}&past_hours=12&forecast_hours=2`;
            const j = await fetch(url).then(r => r.json()).catch(() => null); if (!j) return { ok: false };
            const getH = (k, i = 0) => j.hourly?.[k]?.[i] ?? null; const getM = k => j.minutely_15?.[k] ? j.minutely_15[k].slice(0, 4) : null; const cur = j.current || {};
            const pack = { ok: true, model_elev: j.elevation ?? null, t_raw: cur.temperature_2m ?? getH('temperature_2m'), rh: cur.relative_humidity_2m ?? getH('relative_humidity_2m'), wind: cur.wind_speed_10m ?? getH('wind_speed_10m'), gust: cur.wind_gusts_10m ?? getH('wind_gusts_10m'), precip_now: cur.precipitation ?? getH('precipitation'), snow_12h: (j.hourly?.snowfall || []).slice(0, 12).reduce((a, b) => a + (b || 0), 0), freeze_h: getH('freezing_level_height'), cape: getH('cape'), m15_lpi: getM('lightning_potential_index'), nowcast60_series: (getM('precipitation') || []).map(v => (v || 0) * 4) };
            pack.nowcast60_max = pack.nowcast60_series.length ? Math.max(...pack.nowcast60_series) : 0;
            return pack;
        }
        async function samplePolyWeather(poly) {
            const bb = turf.bbox(poly); const [minX, minY, maxX, maxY] = bb; const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
            const pts = [[cx, cy], [minX, minY], [minX, maxY], [maxX, minY], [maxX, maxY], [cx, minY], [cx, maxY], [minX, cy], [maxX, cy]].filter(([x, y]) => turf.booleanPointInPolygon([x, y], poly));
            const use = pts.length ? pts : [[cx, cy]]; const res = await Promise.allSettled(use.map(([x, y]) => fetchMicroWeather(x, y))); return res.filter(r => r.status === 'fulfilled' && r.value?.ok).map(r => r.value);
        }

        /* === yer bilgisi === */
        async function showPlaceInfo(lon, lat) {
            const elev = Math.round(await elevSampler.elevationAt(lon, lat, 13).catch(() => NaN));
            let txt = `Lon ${lon.toFixed(5)} • Lat ${lat.toFixed(5)} • Rakım ${isNum(elev) ? elev + ' m' : '–'}`;
            try {
                const u = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&addressdetails=1&zoom=16`;
                const j = await fetch(u, { headers: { 'Accept-Language': 'tr' } }).then(r => r.json());
                const a = j.address || {}; const name = j.name || j.display_name?.split(',').slice(0, 2).join(', ') || '';
                const ilce = a.town || a.city_district || a.suburb || a.village || ''; const il = a.city || a.state || ''; const yol = a.road || a.pedestrian || a.path || '';
                const label = [name, yol, ilce, il].filter(Boolean).join(' • '); txt = (label || j.display_name || txt) + ` • Rakım ${isNum(elev) ? elev + ' m' : '–'}`;
            } catch { }
            byId('placeText').textContent = txt;
        }

        /* === çevresel analiz/overpass (özet) === */
        function polyToOverStr(g) { let ring = null; if (g.geometry.type === 'Polygon') ring = g.geometry.coordinates[0]; else if (g.geometry.type === 'MultiPolygon') ring = g.geometry.coordinates[0][0]; else return null; return ring.map(([lon, lat]) => `${lat} ${lon}`).join(' '); }
        const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.openstreetmap.ru/api/interpreter'];
        async function overpassFetch(q) { for (const ep of OVERPASS) { try { const r = await fetch(ep, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: q }); if (r.ok) return await r.json(); } catch { } } throw new Error('Overpass meşgul'); }
        byId('btnEco').onclick = runEco;
        async function runEco() {
            const sel = drawings.polys.features.find(x => x.properties.id === selectedPolyId); if (!sel) { toast('Önce bir alan seçin'); return; }
            byId('ecoBody').textContent = 'Veri çekiliyor…';
            const polyIn = polyToOverStr(sel);
            const qVeg = `[out:json][timeout:60];(way["landuse"="forest"](poly:"${polyIn}"); relation["landuse"="forest"](poly:"${polyIn}"); way["natural"="wood"](poly:"${polyIn}"); relation["natural"="wood"](poly:"${polyIn}");); out body geom;`;
            const qHyd = `[out:json][timeout:60];(way["natural"="water"](poly:"${polyIn}"); relation["natural"="water"](poly:"${polyIn}");); out body geom;`;
            try {
                const [jV, jH] = await Promise.all([overpassFetch(qVeg), overpassFetch(qHyd)]);
                const gVeg = osmtogeojson(jV, { flatProperties: true }), gHyd = osmtogeojson(jH, { flatProperties: true });
                const forest = gVeg.features.filter(f => (f.properties.landuse === 'forest' || f.properties.natural === 'wood') && /Polygon/.test(f.geometry?.type || ''));
                const water = gHyd.features.filter(f => f.properties.natural === 'water' && /Polygon/.test(f.geometry?.type || ''));
                byId('ecoBody').innerHTML = `<div>🌳 Orman parça: <b>${forest.length}</b> • 🌊 Su parça: <b>${water.length}</b></div><small style="opacity:.65">OSM kapsama değişebilir.</small>`;
                toast('Çevresel analiz tamam');
            } catch { byId('ecoBody').innerHTML = '<i>Overpass meşgul/erişilemedi.</i>'; }
        }

        /* === ekipler & takip (özet) === */
        function ensureTeam(name, lon, lat, color) {
            let f = teams.features.find(t => t.properties.name === name);
            if (f) { f.geometry.coordinates = [lon, lat]; if (color) f.properties.color = color;}
            else { f = { type: 'Feature', properties: { name, color: color || PALETTE[teams.features.length % PALETTE.length] }, geometry: { type: 'Point', coordinates: [lon, lat] } }; teams.features.push(f); }
            let tr = trails.features.find(t => t.properties.name === name);
            if (!tr) { tr = { type: 'Feature', properties: { name, color: f.properties.color }, geometry: { type: 'LineString', coordinates: [[lon, lat]] } }; trails.features.push(tr); }
            else { const coords = tr.geometry.coordinates; const last = coords[coords.length - 1]; if (!last || last[0] !== lon || last[1] !== lat) coords.push([lon, lat]); }
            syncTeams(); renderTeams();
        }
        function renderTeams() {
            const wrap = byId('teamsList'); wrap.innerHTML = '';
            teams.features.forEach((f) => {
                const row = document.createElement('div'); row.style.display = 'grid'; row.style.gridTemplateColumns = '1fr auto auto auto'; row.style.gap = '6px';
                const [lon, lat] = f.geometry.coordinates; const c = f.properties.color || '#3abff8';
                row.innerHTML = `<div><b style="color:${c}">${f.properties.name}</b> <small style="opacity:.75">(${lon.toFixed(4)}, ${lat.toFixed(4)})</small></div>
                      <button class="act" title="Bayrak">🚩</button><button class="act" title="Rota">🧭</button><button class="act" title="Odak">🎯</button>`;
                const [bFlag, bRoute, bFocus] = row.querySelectorAll('button');
                bFlag.onclick = (ev) => { ev.stopPropagation(); drawings.flags.features.push({ type: 'Feature', properties: { name: 'Bayrak:' + f.properties.name, icon: '🚩' }, geometry: { type: 'Point', coordinates: [lon, lat] } }); syncDraw(); };
                bRoute.onclick = (ev) => { ev.stopPropagation(); const me = teams.features.find(t => t.properties.name === 'ME'); if (!me) { toast('Önce “Ben Takip”i açın'); return; } drawOSRMRoute(me.geometry.coordinates, [lon, lat], byId('routeMode').value); };
                bFocus.onclick = (ev) => { ev.stopPropagation(); _selectedTeam = f; map.easeTo({ center: [lon, lat], zoom: 16 }); showPlaceInfo(lon, lat); };
                row.addEventListener('click', () => { _selectedTeam = f; showPlaceInfo(lon, lat); });
                wrap.appendChild(row);
            });
        }
        byId('btnTeamAdd').onclick = () => { const name = (byId('teamName').value || 'AKUT').trim(); const lon = parseFloat(byId('teamLon').value), lat = parseFloat(byId('teamLat').value); if (!name || !isFinite(lon) || !isFinite(lat)) { toast('Ad ve koordinat girin'); return; } ensureTeam(name, lon, lat); uiGroups.right = true; applyUI(); map.easeTo({ center: [lon, lat], zoom: 15 }); };
        byId('btnTeams').onclick = () => focusAllTeams();
        function focusAllTeams() {
            if (!teams.features.length) { toast('Ekip yok'); return; }
            const bb = turf.bbox(teams); map.fitBounds([[bb[0], bb[1]], [bb[2], bb[3]]], { padding: 80, maxZoom: 15 });
        }

        /* === canlı konum + kalite (özet) === */
        const gpsState = { acc: null, lastGood: null };
        function gpsBadge(acc) { if (!isNum(acc)) return ''; if (acc <= 20) return '• GPS: <b>İyi</b>'; if (acc <= 60) return '• GPS: <b>Orta</b>'; return '• GPS: <b>Zayıf</b>'; }
        function updateGpsBadge() { byId('gpsBadge').innerHTML = gpsBadge(gpsState.acc); }
        function startMeWatch() {
            if (!('geolocation' in navigator)) { toast('Geolocation yok'); return; }
            if (meWatchId != null) { navigator.geolocation.clearWatch(meWatchId); meWatchId = null; byId('btnMe').textContent = '📍 Ben Takip: Kapalı'; toast('Takip kapatıldı'); return; }
            meWatchId = navigator.geolocation.watchPosition(p => {
                gpsState.acc = p.coords.accuracy; updateGpsBadge();
                const lon = p.coords.longitude, lat = p.coords.latitude;
                ensureTeam('YÖNETİM', lon, lat, '#22c55e'); showPlaceInfo(lon, lat);
                checkRouteAnnounce([lon, lat]); checkOffRoute([lon, lat]);
                // Yol eşleme için iz güncelleme (ME)
                try { mapMatchUpdate('ME'); } catch { }
            }, () => { }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 12000 });
            byId('btnMe').textContent = '📍 Ben Takip: Açık'; toast('Takip açık');
        }
        byId('btnMe').onclick = startMeWatch;
        byId('btnHere').onclick = () => { if ('geolocation' in navigator) { navigator.geolocation.getCurrentPosition(p => { const lon = p.coords.longitude, lat = p.coords.latitude; ensureTeam('YÖNETİM', lon, lat, '#22c55e'); map.easeTo({ center: [lon, lat], zoom: 16 }); drawings.flags.features.push({ type: 'Feature', properties: { name: '', icon: '📍' }, geometry: { type: 'Point', coordinates: [lon, lat] } }); syncDraw(); showPlaceInfo(lon, lat); }); } };

        /* === rota + TTS (özet) === */
        byId('btnRouteAB').onclick = () => { setDrawMode('routeab'); toast('Rota: A noktasına tıklayın, sonra B'); routeAB = { pA: null, pB: null }; };
        byId('btnRouteClear').onclick = () => { setRoute(fc()); routeSteps = []; announced.clear(); pre700.clear(); pre250.clear(); routeDest = null; offRouteSince = null; toast('Rota silindi'); };
        byId('btnRoute').onclick = () => routeFromMeToTarget();
        byId('btnNav').onclick = () => { if (!('speechSynthesis' in window)) return toast('Tarayıcı TTS desteklemiyor'); if (!routeSteps.length) return toast('Önce rota oluşturun'); say('Navigasyon başlıyor.'); };
        let routeAB = { pA: null, pB: null };
        map.on('click', e => { if (drawMode !== 'routeab') return; const pt = [e.lngLat.lng, e.lngLat.lat]; if (!routeAB.pA) { routeAB.pA = pt; toast('A kaydedildi, şimdi B tıklayın'); return; } routeAB.pB = pt; drawOSRMRoute(routeAB.pA, routeAB.pB, byId('routeMode').value); clearDrawMode(); });
        function setRoute(geo) { routeData = geo || fc(); setData('route', routeData); }
        async function fetchRoute(a, b, mode = 'car') {
            try {
                const base = mode === 'foot' ? OSRM_FOOT : OSRM_CAR;
                const url = `${base}/${a[0]},${a[1]};${b[0]},${b[1]}?overview=full&geometries=geojson&steps=true&alternatives=false`;
                const j = await fetch(url).then(r => r.json()); const route = j.routes?.[0]; if (!route) return null;
                const steps = (route.legs || []).flatMap(l => l.steps || []);
                return { feature: { type: 'Feature', geometry: route.geometry, properties: { duration: route.duration, distance: route.distance } }, steps };
            } catch { return null; }
        }
        async function drawOSRMRoute(a, b, mode = 'car') {
            const r = await fetchRoute(a, b, mode);
            if (!r) { toast('Rota bulunamadı'); setRoute(fc()); return; }
            routeSteps = r.steps || []; announced.clear(); pre700.clear(); pre250.clear();
            routeDest = b; routeModeUsed = mode; offRouteSince = null;
            setRoute({ type: 'FeatureCollection', features: [r.feature] });
            const bb = turf.bbox(r.feature); uiGroups.right = true; applyUI(); map.fitBounds([[bb[0], bb[1]], [bb[2], bb[3]]], { padding: 80, maxZoom: 16 });
            const km = (r.feature.properties.distance / 1000).toFixed(1), min = Math.round(r.feature.properties.duration / 60);
            say(`Rota bulundu. Toplam ${km} kilometre, yaklaşık ${min} dakika.`);
            toast('Rota çizildi'); applyOverlayOpacity();
        }
        function routeFromMeToTarget() {
            const me = teams.features.find(t => t.properties.name === 'ME'); if (!me) { toast('Önce ME konumunu aç'); return; }
            if (_selectedTeam) { drawOSRMRoute(me.geometry.coordinates, _selectedTeam.geometry.coordinates, byId('routeMode').value); return; }
            const f = drawings.polys.features.find(x => x.properties.id === selectedPolyId); if (f) { const c = turf.centroid(f).geometry.coordinates; drawOSRMRoute(me.geometry.coordinates, c, byId('routeMode').value); return; }
            toast('Hedef seçili değil (Ekip veya Poligon)');
        }
        let ttsLast = '', ttsBusy = false, ttsQueue = [];
        function say(t) { ttsQueue.push(t); if (!ttsBusy) ttsNext(); }
        function ttsNext() { if (!ttsQueue.length) { ttsBusy = false; return; } ttsBusy = true; const text = ttsQueue.shift(); ttsLast = text; const synth = window.speechSynthesis; if (!synth) { ttsBusy = false; return; } const u = new SpeechSynthesisUtterance(text); u.lang = 'tr-TR'; u.onend = () => { ttsBusy = false; ttsNext(); }; synth.speak(u); }
        function ttsRepeat() { if (!ttsLast) return toast('Son anons yok'); say('Tekrar: ' + ttsLast); }
        function thresholds() { return routeModeUsed === 'foot' ? [700, 250, 40] : [700, 250, 70]; }
        function makeInstruction(step) { const m = step.maneuver || {}, name = step.name ? ` ${step.name}` : ''; if (m.type === 'arrive') return `Hedefe ulaştınız.`; const dir = { 'left': 'sola', 'right': 'sağa', 'slight left': 'hafif sola', 'slight right': 'hafif sağa', 'sharp left': 'keskin sola', 'sharp right': 'keskin sağa', 'uturn': 'U dönüşü' }[m.modifier] || 'dönün'; if (m.type === 'turn') return `${dir}${name ? ' ' + name : ''}.`; if (m.type === 'roundabout') return `${m.exit ? m.exit + '. çıkıştan' : ''} dönel kavşaktan çıkın.`; if (m.type === 'keep') return `${m.modifier === 'left' ? 'sol şeritte' : 'sağ şeritte'} devam edin.`; return `İlerleyin.`; }
        function checkRouteAnnounce(me) {
            if (!routeSteps.length) return;
            const [d700, d250, d70] = thresholds();
            for (let i = 0; i < routeSteps.length; i++) {
                const step = routeSteps[i]; const target = step.maneuver?.location; if (!Array.isArray(target)) continue;
                const d = haversine(me, [target[0], target[1]]);
                if (d < d70 && !announced.has(i)) { say(makeInstruction(step)); announced.add(i); break; }
                if (d < d250 && !pre250.has(i)) { say(`${d250} m sonra ${makeInstruction(step)}`); pre250.add(i); break; }
                if (d < d700 && !pre700.has(i)) { say(`${d700} m sonra ${makeInstruction(step)}`); pre700.add(i); break; }
            }
        }
        function checkOffRoute(me) {
            if (!routeData.features.length || !routeDest) return;
            try {
                const line = routeData.features[0];
                const d = turf.pointToLineDistance(turf.point(me), line, { units: 'meters' });
                if (d > 40) { if (!offRouteSince) offRouteSince = Date.now(); if (Date.now() - offRouteSince > 6000) { offRouteSince = null; say('Rota dışına çıkıldı, yeniden hesaplıyorum.'); drawOSRMRoute(me, routeDest, routeModeUsed); } }
                else offRouteSince = null;
            } catch { }
        }

        /* === map-matching (opsiyonel) === */
        let mmBuf = [];
        function mapMatchUpdate(name) {
            try {
                const t = teams.features.find(f => f.properties.name === name); if (!t) return;
                const [lon, lat] = t.geometry.coordinates; mmBuf.push([lon, lat]); if (mmBuf.length < 5) return; if (mmBuf.length > 10) mmBuf.shift();
                if (!mapMatchOn || routeModeUsed === 'foot') return;
                const coords = mmBuf.map(p => p.join(',')).join(';');
                fetch(`${OSRM_MATCH}/${coords}?geometries=geojson&radiuses=${new Array(mmBuf.length).fill(20).join(';')}`)
                    .then(r => r.json()).then(j => {
                        const trace = j.matchings?.[0]?.geometry; if (!trace) return;
                        let tr = trails.features.find(xx => xx.properties.name === name);
                        if (!tr) { tr = { type: 'Feature', properties: { name, color: '#22c55e' }, geometry: { type: 'LineString', coordinates: trace.coordinates } }; trails.features.push(tr); }
                        else { tr.geometry.coordinates = tr.geometry.coordinates.concat(trace.coordinates.slice(-2)); }
                        syncTeams(); applyOverlayOpacity();
                    }).catch(() => { });
            } catch { }
        }

        /* === export/kaydet === */
        byId('btnExportGeo').onclick = () => { const out = { type: 'FeatureCollection', features: [] };['flags', 'lines', 'polys', 'labels'].forEach(id => out.features.push(...drawings[id].features)); out.features.push(...teams.features.map(f => ({ ...f, properties: { ...f.properties, _type: 'team' } }))); const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'akut_operasyon.geojson'; a.click(); URL.revokeObjectURL(a.href); };
        byId('btnExportPNG').onclick = () => { const url = map.getCanvas().toDataURL('image/png'); const a = document.createElement('a'); a.href = url; a.download = 'harita.png'; a.click(); };
        byId('btnExportPDF').onclick = () => { const { jsPDF } = window.jspdf; const pdf = new jsPDF({ orientation: 'landscape', unit: 'px', format: [map.getCanvas().width, map.getCanvas().height] }); const img = map.getCanvas().toDataURL('image/png'); pdf.addImage(img, 'PNG', 0, 0, map.getCanvas().width, map.getCanvas().height); pdf.save('harita.pdf'); };
        byId('btnSave').onclick = () => { localStorage.setItem('akut:drawings', JSON.stringify(drawings)); localStorage.setItem('akut:teams', JSON.stringify(teams)); localStorage.setItem('akut:trails', JSON.stringify(trails)); toast('Yerel kaydedildi'); };
        byId('btnReplay').onclick = () => { try { const d = JSON.parse(localStorage.getItem('akut:drawings') || 'null'); const t = JSON.parse(localStorage.getItem('akut:teams') || 'null'); const tr = JSON.parse(localStorage.getItem('akut:trails') || 'null'); if (d) { drawings.flags = d.flags; drawings.lines = d.lines; drawings.polys = d.polys; drawings.labels = d.labels || fc(); syncDraw(); } if (t) { teams.features = t.features || []; } if (tr) { trails.features = tr.features || []; } syncTeams(); renderTeams(); toast('Yüklendi'); } catch { toast('Kayıt bulunamadı'); } };

        /* === WS === */
        byId('btnWS').onclick = () => { const def = wsUrl || 'wss://echo.websocket.events'; const url = prompt('WSS adresi:', def); if (!url) return; wsUrl = url; connectWS(); };
        function connectWS() {
            if (ws) { try { ws.close(); } catch { } ws = null; }
            try {
                ws = new WebSocket(wsUrl);
                ws.onopen = () => toast('WS bağlandı');
                ws.onclose = () => toast('WS kapandı');
                ws.onerror = () => toast('WS hata');
                ws.onmessage = (ev) => {
                    try {
                        const msg = JSON.parse(ev.data);
                        if (msg.team && isFinite(msg.lon) && isFinite(msg.lat)) { ensureTeam(msg.team, msg.lon, msg.lat, msg.color); try { mapMatchUpdate(msg.team); } catch { } }
                        if (msg.cmd === 'flag' && msg.team) { const t = teams.features.find(x => x.properties.name === msg.team); if (t) { drawings.flags.features.push({ type: 'Feature', properties: { name: 'Bayrak:' + msg.team, icon: '🚩' }, geometry: { type: 'Point', coordinates: t.geometry.coordinates } }); syncDraw(); } }
                    } catch { }
                };
            } catch { toast('WS açılamadı'); }
        }

        /* === Deprem === */
        map.on('load', () => {
            map.addSource('base-osm', { type: 'raster', tiles: [OSM], tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap, © ESRI, © OpenTopoMap' });
            map.addSource('base-sat', { type: 'raster', tiles: [ESRI], tileSize: 256, maxzoom: 19 });
            map.addSource('base-topo', { type: 'raster', tiles: [OTM], tileSize: 256, maxzoom: 19 });
            map.addLayer({ id: 'layer-osm', type: 'raster', source: 'base-osm' });
            map.addLayer({ id: 'layer-sat', type: 'raster', source: 'base-sat', layout: { visibility: 'none' } });
            map.addLayer({ id: 'layer-topo', type: 'raster', source: 'base-topo', layout: { visibility: 'none' } });
            map.addSource('dem', { type: 'raster-dem', tiles: [TERRARIUM], tileSize: 256, maxzoom: 15, encoding: 'terrarium' });

            addGeo('polys', drawings.polys);
            map.addLayer({
                id: 'polys', type: 'fill', source: 'polys',
                paint: { 'fill-color': ['coalesce', ['get', 'fill'], 'rgba(120,200,255,0.16)'], 'fill-outline-color': ['case', ['==', ['get', 'selected'], true], '#ff6b6b', '#8ec1ff'], 'fill-opacity': overlayAlpha }
            });

            addGeo('route', routeData);
            map.addLayer({
                id: 'route-line', type: 'line', source: 'route',
                paint: { 'line-color': '#00e0ff', 'line-width': 5, 'line-opacity': overlayAlpha }
            });

            addGeo('lines', drawings.lines);
            map.addLayer({
                id: 'lines', type: 'line', source: 'lines',
                layout:{'line-cap': 'round'},
                paint: { 'line-color': '#ffd047', 'line-width': 3,   'line-opacity': overlayAlpha }
            });

            addGeo('trails', trails);
            map.addLayer({
                id: 'trails-line', type: 'line', source: 'trails',
                layout:{'line-join': 'round'},
                paint: { 'line-color': ['coalesce', ['get', 'color'], '#888'], 'line-width': 2, 'line-opacity': overlayAlpha }
               
            });

            addGeo('flags', drawings.flags);
            map.addLayer({
                id: 'flags', type: 'symbol', source: 'flags',
                layout: { 'text-field': '{icon} {name}', 'text-size': ['interpolate', ['linear'], ['zoom'], 8, 12, 14, 16, 18, 18], 'text-offset': [0, -1.2], 'text-anchor': 'bottom', 'text-allow-overlap': true },
                paint: { 'text-halo-color': '#000', 'text-halo-width': 1 }
            });

            addGeo('teams', teams);
            map.addLayer({
                id: 'teams-circles', type: 'circle', source: 'teams',
                paint: { 'circle-radius': 8, 'circle-color': ['coalesce', ['get', 'color'], '#3abff8'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5, 'circle-opacity': overlayAlpha }
            });
            map.addLayer({
                id: 'teams-labels', type: 'symbol', source: 'teams',
                layout: { 'text-field': '{name}', 'text-size': ['interpolate', ['linear'], ['zoom'], 8, 12, 14, 16, 18, 18], 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-allow-overlap': true },
                paint: { 'text-halo-color': '#000', 'text-halo-width': 1.2 }
            });

            addGeo('labels', drawings.labels);
            map.addLayer({
                id: 'labels-anno', type: 'symbol', source: 'labels',
                layout: { 'text-field': '{text}', 'text-size': ['interpolate', ['linear'], ['zoom'], 8, 13, 14, 15, 18, 17], 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-allow-overlap': true },
                paint: { 'text-color': ['coalesce', ['get', 'color'], '#ffffff'], 'text-halo-color': '#000', 'text-halo-width': 1.2 }
            });

            // Deprem katmanı
            addGeo('quakes', quakes);
            map.addLayer({
                id: 'quakes-pulse', type: 'circle', source: 'quakes',
                paint: { 'circle-radius': ['+', ['*', ['get', 'pulse'], 1], 8], 'circle-color': '#ff3b30', 'circle-opacity': overlayAlpha * 0.26 }
            });
            map.addLayer({
                id: 'quakes-dot', type: 'circle', source: 'quakes',
                paint: { 'circle-radius': 5, 'circle-color': '#ff3b30', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.2, 'circle-opacity': overlayAlpha }
            });
            //$1
            // Force a known font stack for all text layers (labels) 
            //Tüm metin katmanları (etiketler) için bilinen bir yazı tipi yığınını zorunlu kıl
            const FONT = ['Open Sans Regular', 'Arial Unicode MS Regular'];
            ['flags', 'teams-labels', 'labels-anno', 'quakes-label'].forEach(id => { try { map.setLayoutProperty(id, 'text-font', FONT); } catch { } });

            map.on('click', 'polys', e => { const f = e.features?.[0]; if (!f) return; selectPolygon(f.properties.id); analyzeSelectedPolygon(); });
            map.on('click', 'quakes-dot', quakePopup);
            map.on('click', 'quakes-pulse', quakePopup);
            map.on('mousemove', e => byId('coords').textContent = `Lon ${e.lngLat.lng.toFixed(4)} • Lat ${e.lngLat.lat.toFixed(4)} • Z ${map.getZoom().toFixed(1)}`);

            // Başlangıç UI yükle
            loadUI(); applyUI();

            // Veri akışları
            fetchWeatherBar(); setInterval(fetchWeatherBar, 180000);
            fetchQuakes(); setInterval(fetchQuakes, 60000); startQuakePulse();
        });

        function quakePopup(e) {
            const f = e.features && e.features[0]; if (!f) return;
            const [lon, lat] = f.geometry.coordinates;
            const t = new Date(Number(f.properties.time || Date.now()));
            const html = `<div style="font:600 13px system-ui">
                    <div><b>Deprem</b> — M${f.properties.mag}</div>
                    <div>${f.properties.place || ''}</div>
                    <div>Derinlik: <b>${f.properties.depth}</b> km</div>
                    <div>Zaman: ${t.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</div>
                  </div>`;
            new maplibregl.Popup({ closeButton: true, offset: 12 }).setLngLat([lon, lat]).setHTML(html).addTo(map);
        }
        function startQuakePulse() { setInterval(() => { quakes.features.forEach(f => { f.properties.pulse = ((f.properties.pulse || 0) + 1) % 30; }); setData('quakes', quakes); }, 400); }
        async function fetchUSGS() {
            try {
                const feed = (quakeWindow === 'hour') ? 'all_hour' : 'all_day';
                const url = `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/${feed}.geojson`;
                const j = await fetch(url).then(r => r.json());
                const feats = (j.features || []).slice(0, 500).map(f => {
                    const c = f.geometry?.coordinates || [0, 0, 0];
                    const mag = (f.properties?.mag != null) ? Number(f.properties.mag).toFixed(1) : '–';
                    const place = (f.properties?.place || '');
                    const time = f.properties?.time || Date.now();
                    const depth = Number(c[2] || 0).toFixed(1);
                    return { type: 'Feature', properties: { mag, place, time, depth, pulse: 10 }, geometry: { type: 'Point', coordinates: [c[0], c[1]] } };
                });
                return feats;
            } catch { return []; }
        }
        function inTR([lon, lat]) { return lon >= 25 && lon <= 45 && lat >= 35 && lat <= 43; }
        async function fetchQuakes(force = false) {
            try {
                // USGS (CORS güvenli)
                let feats = await fetchUSGS();
                if (quakeTurkeyOnly) feats = feats.filter(f => inTR(f.geometry.coordinates));
                quakes.features = feats.slice(0, 100);
                setData('quakes', quakes);
                renderQuakeList();
            } catch (e) { }
        }
        function renderQuakeList() {
            const wrap = byId('quakeList'); wrap.innerHTML = '';
            quakes.features.forEach((f) => {
                const [lon, lat] = f.geometry.coordinates;
                const t = new Date(f.properties.time);
                const row = document.createElement('div');
                row.style.display = 'grid'; row.style.gridTemplateColumns = '1fr auto'; row.style.gap = '6px';
                row.innerHTML = `<div><b>M${f.properties.mag}</b> • ${f.properties.place || '—'}<br>
                      <small>${t.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })} • Derinlik ${f.properties.depth} km</small></div>
                      <button class="act">🎯</button>`;
                row.querySelector('button').onclick = () => { uiGroups.right = true; applyUI(); map.easeTo({ center: [lon, lat], zoom: 8 }); quakePopup({ features: [f], lngLat: { lng: lon, lat: lat } }); };
                wrap.appendChild(row);
            });
        }
        byId('btnRefreshQuake').onclick = () => fetchQuakes(true);

        /* === küçük yardımcılar === */
        function openRightIfHidden() { if (uiGroups.right === false) { uiGroups.right = true; applyUI(); } }
        map.on('click', (e) => { showPlaceInfo(e.lngLat.lng, e.lngLat.lat); });

        /* === Sağ tık / Uzun bas bağlam menüsü: ekip, bayrak, etiket, rota === */
        const ctx = byId('ctx');
        let ctxState = { lon: null, lat: null, point: null, hit: null };

        function openCtx(lon, lat, point, hit) {
            ctxState = { lon, lat, point, hit };
            ctx.innerHTML = renderCtxMenu(hit);
            const { x, y } = point;
            ctx.style.left = Math.min(window.innerWidth - 260, Math.max(8, x + 6)) + 'px';
            ctx.style.top = Math.min(window.innerHeight - 260, Math.max(8, y + 6)) + 'px';
            ctx.style.display = 'block';
        }
        function closeCtx() { ctx.style.display = 'none'; }

        function nearestOfFC(fc, type, point, tol) {
            let best = null, dmin = Infinity, idx = -1;
            const feats = (fc && fc.features) || [];
            for (let i = 0; i < feats.length; i++) {
                const f = feats[i]; if (f.geometry?.type !== 'Point') continue;
                const [lon, lat] = f.geometry.coordinates;
                const p = map.project({ lng: lon, lat: lat });
                const d = Math.hypot(p.x - point.x, p.y - point.y);
                if (d < dmin) { dmin = d; best = { type, index: i, feature: f, lon, lat, dist: d }; }
            }
            return (best && dmin <= tol) ? best : null;
        }
        function findNearestFeature(point, tol = 18) {
            const cand = [];
            const a = nearestOfFC(teams, 'team', point, tol); if (a) cand.push(a);
            const b = nearestOfFC(drawings.flags, 'flag', point, tol); if (b) cand.push(b);
            const c = nearestOfFC(drawings.labels, 'label', point, tol); if (c) cand.push(c);
            cand.sort((x, y) => x.dist - y.dist);
            return cand[0] || null;
        }

        function renderCtxMenu(hit) {
            const hasHit = !!hit;
            const type = hit?.type;
            const title = hasHit ? (
                type === 'team' ? `👥 ${hit.feature.properties.name}` :
                    type === 'Flag' ? ` ${hit.feature.properties.name || 'Bayrak'}` : /** sonra dön Mcs01*/
                        `📝 ${hit.feature.properties.text || 'Etiket'}`
            ) : `🗺️ Lat ${ctxState.lat.toFixed(5)} • Lon ${ctxState.lon.toFixed(5)}`;

            return `
                  <div style="padding:4px 8px; opacity:.9; font-weight:800">${title}</div>
                  <div class="sep"></div>

                  <div class="item" data-act="team-add">👥 Ekip ekle/taşı buraya</div>
                  <div class="item" data-act="flag-add">🚩 Bayrak ata</div>
                  ${type === 'label'
                    ? `<div class="item" data-act="label-edit">📝 Etiketi düzenle</div>
                        <div class="item" data-act="hit-rename">✏️ Adını/Metni değiştir</div>
                        <div class="item" data-act="hit-delete">🗑 Etiketi sil</div>`
                    : `<div class="item" data-act="label-add">📝 Etiket ekle</div>`
                }
                  ${hasHit && type !== 'label'
                    ? `<div class="item" data-act="hit-rename">✏️ Adını değiştir</div>
                        <div class="item" data-act="hit-delete">🗑 Sil</div>`
                    : ``}

                  ${hasHit ? `<div class="item" data-act="hit-focus">🎯 Buna odaklan</div>` : ``}

                  <div class="sep"></div>
                  <div class="item" data-act="route-set-a">🧭 Rota: A (başlangıç)</div>
                  <div class="item" data-act="route-set-b">🧭 Rota: B (hedef)</div>
                  <div class="item" data-act="route-me-here">🧭 ME → burası</div>
                  <div class="item" data-act="route-clear">🗑 Rota sil</div>
                  `;
        }

        ctx.addEventListener('click', e => {
            const it = e.target.closest('.item'); if (!it) return;
            const act = it.dataset.act; e.stopPropagation();
            const { lon, lat, hit } = ctxState;

            if (act === 'team-add') {
                const def = 'AKUT' + (teams.features.length + 1);
                const name = (prompt('Ekip adı:', def) || '').trim();
                if (name) { ensureTeam(name, lon, lat); renderTeams(); syncTeams(); toast('Ekip eklendi/taşındı'); }
                closeCtx(); return;
            }

            if (act === 'flag-add') {
                const name = (prompt('Bayrak adı:', '🚩 Bayrak') || '').trim();
                drawings.flags.features.push({ type: 'Feature', properties: { name: name || 'Bayrak', icon: '🚩' }, geometry: { type: 'Point', coordinates: [lon, lat] } });
                syncDraw(); toast('🚩 Bayrak eklendi'); closeCtx(); return;
            }

            if (act === 'label-add') {
                const text = (prompt('Etiket metni:', 'Etiket') || '').trim();
                if (!text) { closeCtx(); return; }
                const color = (prompt('Renk (hex):', '#ffffff') || '#ffffff').trim();
                drawings.labels.features.push({ type: 'Feature', properties: { id: uid('label_'), text, color }, geometry: { type: 'Point', coordinates: [lon, lat] } });
                syncDraw(); toast('📝 Etiket eklendi'); closeCtx(); return;
            }

            if (act === 'label-edit') {
                if (!hit || hit.type !== 'label') { closeCtx(); return; }
                const f = drawings.labels.features[hit.index];
                const newText = (prompt('Yeni metin:', f.properties.text || '') || '').trim();
                if (newText) { f.properties.text = newText; }
                const newColor = prompt('Renk (hex) (# ile):', f.properties.color || '#ffffff');
                if (newColor) { f.properties.color = newColor; }
                syncDraw(); toast('📝 Etiket güncellendi'); closeCtx(); return;
            }

            if (act === 'hit-rename') {
                if (!hit) { closeCtx(); return; }
                if (hit.type === 'team') {
                    const f = teams.features[hit.index];
                    const old = f.properties.name || 'Ekip';
                    const name = (prompt('Yeni ekip adı:', old) || '').trim();
                    if (name && name !== old) {
                        f.properties.name = name;
                        const tr = trails.features.find(t => t.properties.name === old);
                        if (tr) tr.properties.name = name;
                        syncTeams(); renderTeams(); toast('Ekip adı güncellendi');
                    }
                } else if (hit.type === 'flag') {
                    const f = drawings.flags.features[hit.index];
                    const old = f.properties.name || 'Bayrak';
                    const name = (prompt('Yeni ad:', old) || '').trim();
                    if (name) { f.properties.name = name; syncDraw(); toast('Bayrak adı güncellendi'); }
                } else if (hit.type === 'label') {
                    const f = drawings.labels.features[hit.index];
                    const old = f.properties.text || 'Etiket';
                    const name = (prompt('Yeni metin:', old) || '').trim();
                    if (name) { f.properties.text = name; syncDraw(); toast('Etiket metni güncellendi'); }
                }
                closeCtx(); return;
            }

            if (act === 'hit-delete') {
                if (!hit) { closeCtx(); return; }
                if (hit.type === 'team') {
                    teams.features.splice(hit.index, 1);
                    const idx = trails.features.findIndex(t => t.properties.name === hit.feature.properties.name);
                    if (idx >= 0) trails.features.splice(idx, 1);
                    syncTeams(); renderTeams(); toast('Ekip silindi');
                } else if (hit.type === 'flag') {
                    drawings.flags.features.splice(hit.index, 1); syncDraw(); toast('Bayrak silindi');
                } else if (hit.type === 'label') {
                    drawings.labels.features.splice(hit.index, 1); syncDraw(); toast('Etiket silindi');
                }
                closeCtx(); return;
            }

            if (act === 'hit-focus') {
                if (hit) { map.easeTo({ center: [hit.lon, hit.lat], zoom: 16 }); showPlaceInfo(hit.lon, hit.lat); }
                closeCtx(); return;
            }

            if (act === 'route-set-a') {
                routeAB = { pA: [lon, lat], pB: null }; toast('A noktası kaydedildi, şimdi B seçin');
                closeCtx(); return;
            }
            if (act === 'route-set-b') {
                if (!routeAB?.pA) { toast('Önce A seçin'); closeCtx(); return; }
                routeAB.pB = [lon, lat]; drawOSRMRoute(routeAB.pA, routeAB.pB, byId('routeMode').value);
                clearCtxRouteAB(); closeCtx(); return;
            }
            if (act === 'route-me-here') {
                const me = teams.features.find(t => t.properties.name === 'ME');
                if (!me) { toast('Önce Ben Takip’i açın'); closeCtx(); return; }
                drawOSRMRoute(me.geometry.coordinates, [lon, lat], byId('routeMode').value);
                closeCtx(); return;
            }
            if (act === 'route-clear') {
                setRoute({ type: 'FeatureCollection', features: [] });
                routeSteps = []; announced.clear(); pre700.clear(); pre250.clear(); routeDest = null; offRouteSince = null;
                toast('Rota silindi'); closeCtx(); return;
            }
        });
        function clearCtxRouteAB() { routeAB = { pA: null, pB: null }; }

        /* Haritanın kendi menüsünü kapat + sağ tık/uzun bas ile aç */
        map.getCanvas().addEventListener('contextmenu', ev => ev.preventDefault());
        map.on('contextmenu', e => openCtx(e.lngLat.lng, e.lngLat.lat, e.point, findNearestFeature(e.point, 18)));
        let lpTimer = null;
        map.on('touchstart', e => {
            if (!e.originalEvent?.touches?.length) return;
            const t = e.originalEvent.touches[0];
            const pt = { x: t.clientX, y: t.clientY };
            const lngLat = map.unproject(pt);
            lpTimer = setTimeout(() => openCtx(lngLat.lng, lngLat.lat, pt, findNearestFeature(pt, 22)), 550);
        });
        map.on('touchend', () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; } });
        document.addEventListener('click', e => { if (!ctx.contains(e.target)) closeCtx(); });

        /* Ekip isimlerini daha okunur yap (halo ve overlap) — map load sonrası uyguluyoruz */
        map.on('load', () => {
            try {
                map.setPaintProperty('teams-labels', 'text-halo-width', 2);
                map.setLayoutProperty('teams-labels', 'text-allow-overlap', true);
            } catch { }
        });
 map.addControl(new maplibregl.FullscreenControl());
        
    // </script>