{/* <script id="akut-ops-v6"> */}
(function(){
  const LS_OPS = 'akut.ops.v1';           // tüm operasyon kayıtları [{id,name,type,createdAt,updatedAt}]
  const LS_ACTIVE = 'akut.ops.active.v1'; // aktif operasyon id
  const LS_STORE_PREFIX = 'akut.ops.store.'; // op-id bazlı state (çalışma verileri)
  const AUTOSAVE_MS = 2500;               // 2.5sn otomatik kayıt

  const $ = (sel, root=document) => root.querySelector(sel);
  const $$ = (sel, root=document) => Array.from(root.querySelectorAll(sel));
  const nowISO = () => new Date().toISOString();
  const uid = () => 'op_'+Math.random().toString(36).slice(2,9)+Date.now().toString(36);

  function readOps(){ try{ return JSON.parse(localStorage.getItem(LS_OPS)) || []; }catch(_){ return []; } }
  function writeOps(arr){ localStorage.setItem(LS_OPS, JSON.stringify(arr)); }
  function getActiveId(){ return localStorage.getItem(LS_ACTIVE) || null; }
  function setActiveId(id){ if(id) localStorage.setItem(LS_ACTIVE, id); else localStorage.removeItem(LS_ACTIVE); }
  function storeKey(id){ return LS_STORE_PREFIX + id; }
  function readStore(id){ try{ return JSON.parse(localStorage.getItem(storeKey(id))) || {}; }catch(_){ return {}; } }
  function writeStore(id, obj){ localStorage.setItem(storeKey(id), JSON.stringify(obj)); }
  function deleteStore(id){ localStorage.removeItem(storeKey(id)); }

  // === Kalıcı Çalışma Verisi API'si (uygulamanın kullanması için) ===
  // Uygulama, çalışma verisini set/get edebilir. Otomatik olarak aktif operasyon id'si ile saklanır.
  window.AKUT_setWorkingData = function(payload){ const id=getActiveId(); if(!id) return; const prev=readStore(id); prev.workingData = payload; prev.savedAt = nowISO(); writeStore(id, prev); };
  window.AKUT_getWorkingData = function(){ const id=getActiveId(); if(!id) return null; return readStore(id).workingData || null; };
  window.AKUT_markDone = function(){ const id=getActiveId(); if(!id) return; const s=readStore(id); s.doneAt = nowISO(); writeStore(id,s); };

  // === wxbar / seçilen koordinatın kalıcılığı ===
  window.AKUT_setLastCoord = window.AKUT_setLastCoord || function(lat,lon,pixel){
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const id = getActiveId(); if(!id) return;
    const s = readStore(id);
    s.lastCoord = { lat:Number(lat), lon:Number(lon), pixel: pixel||null, at: nowISO() };
    writeStore(id, s);
    // varsa önceki entegrasyonun kullandığı event'i de tetikle
    window.dispatchEvent(new CustomEvent('akut:updateWxForCoord', { detail: { lat:Number(lat), lon:Number(lon), pixel } }));
  };

  // === UI: Topbar'a operasyon çipi ve "Operasyon" butonu ekle ===
  function ensureTopbarWidgets(){
    const topbar = document.getElementById('topbar') || document.body; // fallback
    let chip = document.getElementById('akut-op-chip');
    let btn = document.getElementById('akut-op-btn');
    if(!chip){
      chip = document.createElement('div'); chip.id='akut-op-chip'; chip.className='akut-ops-chip'; chip.style.marginLeft='8px'; chip.textContent='Operasyon: (yok)';
      const cluster = topbar.querySelector('.cluster');
      (cluster||topbar).appendChild(chip);
    }
    if(!btn){
      btn = document.createElement('button'); btn.id='akut-op-btn'; btn.className='akut-ops-btn'; btn.textContent='Operasyon'; btn.style.marginLeft='6px';
      const cluster = topbar.querySelector('.cluster');
      (cluster||topbar).appendChild(btn);
      btn.addEventListener('click', openModal);
    }
    refreshChip();
  }

  function refreshChip(){
    const chip = document.getElementById('akut-op-chip'); if(!chip) return;
    const id = getActiveId();
    if(!id){ chip.textContent = 'Operasyon: (yok)'; return; }
    const op = readOps().find(o=>o.id===id);
    if(!op){ chip.textContent = 'Operasyon: (yok)'; return; }
    chip.textContent = `Operasyon: ${op.name} • ${op.type}`;
  }

  // === Modal ===
  let mask, modal;
  function buildModal(){
    if(mask){ return; }
    mask = document.createElement('div'); mask.className='akut-modal-mask'; mask.id='akut-op-mask';
    modal = document.createElement('div'); modal.className='akut-modal'; modal.id='akut-op-modal';
    modal.innerHTML = `
      <div class="hdr" style="color:blue;" ><div class="ttl">Operasyon Yöneticisi</div><button class="x" id="akut-op-close">×</button></div>
      <div class="body">
        <div class="row">
          <input id="opName" placeholder="Operasyon adı (örn. Kartepe 2025/10)" />
          <select id="opType">
            <option value="Arama-Kurtarma">Arama-Kurtarma</option>
            <option value="Eğitim">Eğitim</option>
            <option value="Tatbikat">Tatbikat</option>
            <option value="Lojistik">Lojistik</option>
            <option value="Diğer">Diğer</option>
          </select>
          <button class="btn" id="btnYeni" style="color:blue;">Yeni</button>
          <button class="btn" id="btnDuzenle" style="color:orange;">Düzelt</button>
        </div>
        <div class="table" id="opTable"></div>
        <div class="row" style="justify-content:flex-end">
          <button class="btn" id="btnAc" style="color:#BD11A1;">Aç</button>
          <button class="btn danger" id="btnSil" style="color:red;">Sil</button>
        </div>
      </div>`;
    document.body.appendChild(mask); document.body.appendChild(modal);
    $('#akut-op-close').addEventListener('click', closeModal);
    mask.addEventListener('click', closeModal);

    $('#btnYeni').addEventListener('click', onYeni);
    $('#btnDuzenle').addEventListener('click', onDuzenle);
    $('#btnAc').addEventListener('click', onAc);
    $('#btnSil').addEventListener('click', onSil);

    renderTable();
  }

  function openModal(){ buildModal(); mask.style.display='block'; modal.style.display='block'; renderTable(); }
  function closeModal(){ if(mask) mask.style.display='none'; if(modal) modal.style.display='none'; }

  function renderTable(){
    const wrap = $('#opTable'); if(!wrap) return;
    const ops = readOps(); const act = getActiveId();
    const rows = ops.map(o=>{
      const sel = o.id===act ? 'checked' : '';
      const dt = new Date(o.updatedAt||o.createdAt).toLocaleString('tr-TR');
      return `<div class="grid" style=" background-color:rgba(192,192,192,0.3);" data-id="${o.id}">
        <div><label><input type="radio" name="opSel" value="${o.id}" ${sel}/> <b>${o.name}</b> <small style="opacity:.7">• ${o.type}</small></label></div>
        <div><small style="opacity:.6">${dt}</small></div>
        <div><button class="btn" data-act="ac" style="color:#BD11A1;">Aç</button></div>
        <div><button class="btn" data-act="duzelt"style="color:orange;">Düzelt</button></div>
        <div><button class="btn danger" data-act="sil"style="color:red;">Sil</button></div>
      </div>`;
    }).join('') || '<div style="opacity:.7">Kayıt yok. Yeni bir operasyon ekleyin.</div>';
    wrap.innerHTML = rows;
    wrap.querySelectorAll('.grid .btn').forEach(b=>{
      b.addEventListener('click', (ev)=>{
        const id = ev.currentTarget.closest('.grid').getAttribute('data-id');
        const act = ev.currentTarget.getAttribute('data-act');
        if(act==='ac'){ selectOp(id); closeModal(); }
        else if(act==='duzelt'){ fillFormFor(id); }
        else if(act==='sil'){ deleteOp(id); renderTable(); }
      });
    });
    wrap.querySelectorAll('input[name="opSel"]').forEach(r=>{
      r.addEventListener('change', ()=>{/* sadece seçim göstergesi */});
    });
  }

  function readForm(){
    const name = ($('#opName')?.value||'').trim();
    const type = $('#opType')?.value||'Diğer';
    return { name, type };
  }

  function clearForm(){ if($('#opName')) $('#opName').value=''; if($('#opType')) $('#opType').value='Arama-Kurtarma'; }

  function onYeni(){
    const {name,type} = readForm(); if(!name){ alert('Operasyon adı girin.'); return; }
    const ops = readOps(); const id = uid(); const t=nowISO();
    ops.push({ id, name, type, createdAt:t, updatedAt:t }); writeOps(ops);
    setActiveId(id); writeStore(id, { createdAt:t, lastCoord:null, workingData:null });
    refreshChip(); renderTable(); clearForm();
  }

  function fillFormFor(id){ const op = readOps().find(o=>o.id===id); if(!op) return; if($('#opName')) $('#opName').value=op.name; if($('#opType')) $('#opType').value=op.type; }

  function onDuzenle(){
    const {name,type} = readForm(); if(!name){ alert('Yeni değerleri yazın.'); return; }
    const ops = readOps(); const actId = getSelectedId() || getActiveId(); if(!actId){ alert('Önce bir kayıt seçin.'); return; }
    const idx = ops.findIndex(o=>o.id===actId); if(idx<0) return;
    ops[idx] = { ...ops[idx], name, type, updatedAt: nowISO() };
    writeOps(ops); refreshChip(); renderTable();
  }

  function getSelectedId(){ const r = document.querySelector('input[name="opSel"]:checked'); return r ? r.value : null; }

  function selectOp(id){ const exists = readOps().some(o=>o.id===id); if(!exists) return; setActiveId(id); refreshChip(); }

  function onAc(){ const id = getSelectedId(); if(!id){ alert('Açılacak kaydı seçin.'); return; } selectOp(id); closeModal(); }

  function deleteOp(id){
    if(!confirm('Bu operasyonu silmek istediğinize emin misiniz? Kayıtlı çalışma verileri de silinecek.')) return;
    const ops = readOps().filter(o=>o.id!==id); writeOps(ops); deleteStore(id);
    if(getActiveId()===id) setActiveId(null);
    refreshChip();
  }

  function onSil(){ const id = getSelectedId(); if(!id){ alert('Silinecek kaydı seçin.'); return; } deleteOp(id); renderTable(); }

  // === Otomatik kayıt ve geri yükleme ===
  // Not: Çekirdek uygulama kendi verisini AKUT_setWorkingData ile güncelledikçe kalıcı saklanır.
  // Burada örnek olarak: son seçilen koordinatı geri yükleyelim.
  function tryRestore(){
    ensureTopbarWidgets();
    const act = getActiveId();
    if(!act){
      // hiç operasyon yoksa modalı aç
      if(readOps().length===0){ openModal(); }
      return;
    }
    const s = readStore(act);
    // Son koordinatı wxbar'a bastır
    if(s && s.lastCoord){
      window.dispatchEvent(new CustomEvent('akut:updateWxForCoord', { detail: { lat: s.lastCoord.lat, lon: s.lastCoord.lon } }));
    }
    refreshChip();
  }

  // Otomatik kaydetme tetikleyicisi (örnek: her 2.5sn'de çalışan boş bir hook)
  let autosaveTimer = null;
  function startAutosave(){
    clearInterval(autosaveTimer);
    autosaveTimer = setInterval(()=>{
      const id=getActiveId(); if(!id) return;
      const s = readStore(id) || {};
      s.touchedAt = nowISO();
      writeStore(id, s);
    }, AUTOSAVE_MS);
  }

  // Başlat
  window.addEventListener('DOMContentLoaded', ()=>{
    ensureTopbarWidgets();
    buildModal();
    tryRestore();
    startAutosave();
  });

  // Dışa taşı: Uygulamanın başka yerden açması için
  window.AKUT_openOpModal = openModal;
})();
// </script>