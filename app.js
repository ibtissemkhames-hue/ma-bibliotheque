/* Ma Bibliothèque : résumés PDF, images et fichiers, gardés dans le téléphone (IndexedDB).
   Application indépendante : ses propres données, son propre dépôt.
   Stockage : base IndexedDB « bib_v1 » avec 3 tables :
     items  = fiche de chaque élément {id, kind:'pdf'|'img'|'file', title, name, type, size, subj, at}
     blobs  = le fichier lui-même (clé = id)
     thumbs = petite image d'aperçu (clé = id), facultative
   Réglages : localStorage « bib_set » {lang}. */
(function () {
  'use strict';

  /* ---------- réglages et traduction ---------- */
  var SET = { lang: 'fr' };
  try { var s0 = JSON.parse(localStorage.getItem('bib_set') || '{}'); if (s0 && (s0.lang === 'fr' || s0.lang === 'ar')) SET.lang = s0.lang; } catch (e) { }
  function saveSet() { try { localStorage.setItem('bib_set', JSON.stringify(SET)); } catch (e) { } }
  function tt(fr, ar) { return SET.lang === 'ar' ? ar : fr; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(id) { return document.getElementById(id); }

  /* ---------- base de données IndexedDB ---------- */
  var DBP = null;
  function db() {
    if (DBP) return DBP;
    DBP = new Promise(function (ok, ko) {
      if (!window.indexedDB) { ko(new Error('no-idb')); return; }
      var r = indexedDB.open('bib_v1', 1);
      r.onupgradeneeded = function () {
        var d = r.result;
        if (!d.objectStoreNames.contains('items')) d.createObjectStore('items', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');
        if (!d.objectStoreNames.contains('thumbs')) d.createObjectStore('thumbs');
      };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { ko(r.error); };
    });
    return DBP;
  }
  function tx(stores, mode, fn) {
    return db().then(function (d) {
      return new Promise(function (ok, ko) {
        var t = d.transaction(stores, mode), out;
        t.oncomplete = function () { ok(out); };
        t.onerror = function () { ko(t.error); };
        t.onabort = function () { ko(t.error || new Error('abort')); };
        out = fn(t);
      });
    });
  }
  function reqVal(r, cb) { r.onsuccess = function () { cb(r.result); }; }
  function getAllItems() { var res = []; return tx(['items'], 'readonly', function (t) { reqVal(t.objectStore('items').getAll(), function (v) { res.push.apply(res, v || []); }); }).then(function () { return res; }); }
  function getBlob(store, id) { var res = null; return tx([store], 'readonly', function (t) { reqVal(t.objectStore(store).get(id), function (v) { res = v || null; }); }).then(function () { return res; }); }
  function putItem(it, blob, thumb) {
    return tx(['items', 'blobs', 'thumbs'], 'readwrite', function (t) {
      t.objectStore('items').put(it);
      if (blob) t.objectStore('blobs').put(blob, it.id);
      if (thumb) t.objectStore('thumbs').put(thumb, it.id);
    });
  }
  function putThumb(id, thumb) { return tx(['thumbs'], 'readwrite', function (t) { t.objectStore('thumbs').put(thumb, id); }); }
  function delItem(id) {
    return tx(['items', 'blobs', 'thumbs'], 'readwrite', function (t) {
      t.objectStore('items').delete(id); t.objectStore('blobs').delete(id); t.objectStore('thumbs').delete(id);
    });
  }

  /* ---------- état de l'interface ---------- */
  var ITEMS = [];          // fiches chargées
  var THUMBS = {};         // id -> URL d'aperçu (objectURL), ou '' si aucun
  var U = { q: '', kind: 'all', subj: '' };

  function kindOf(f) {
    var ty = (f.type || '').toLowerCase(), nm = (f.name || '').toLowerCase();
    if (ty === 'application/pdf' || /\.pdf$/.test(nm)) return 'pdf';
    if (/^image\//.test(ty) || /\.(jpe?g|png|webp|gif|heic|heif|bmp)$/.test(nm)) return 'img';
    return 'file';
  }
  function fmtSize(n) {
    if (!n && n !== 0) return '';
    if (n < 1024) return n + ' o';
    if (n < 1024 * 1024) return Math.round(n / 1024) + ' Ko';
    if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0).replace('.', ',') + ' Mo';
    return (n / 1024 / 1024 / 1024).toFixed(1).replace('.', ',') + ' Go';
  }
  function fmtSizeL(n) { var s = fmtSize(n); return SET.lang === 'ar' ? s.replace(' Ko', ' ك.ب').replace(' Mo', ' م.ب').replace(' Go', ' ج.ب').replace(' o', ' ب') : s; }
  function fmtDate(ts) {
    try { return new Date(ts).toLocaleDateString(SET.lang === 'ar' ? 'ar-DZ' : 'fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return ''; }
  }
  function kindLabel(k) { return k === 'pdf' ? 'PDF' : k === 'img' ? tt('IMAGE', 'صورة') : tt('FICHIER', 'ملف'); }
  function kindEmoji(k) { return k === 'pdf' ? '📄' : k === 'img' ? '🖼️' : '📁'; }
  function baseName(n) { return String(n || '').replace(/\.[a-z0-9]{1,5}$/i, ''); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function subjects() {
    var m = {}; ITEMS.forEach(function (it) { if (it.subj) m[it.subj] = (m[it.subj] || 0) + 1; });
    return Object.keys(m).sort(function (a, b) { return a.localeCompare(b, 'fr'); }).map(function (k) { return { s: k, n: m[k] }; });
  }

  /* ---------- affichage ---------- */
  function applyLang() {
    var h = document.documentElement;
    h.lang = SET.lang; h.dir = SET.lang === 'ar' ? 'rtl' : 'ltr';
    document.title = tt('Ma Bibliothèque', 'مكتبتي');
    $('hTitle').textContent = tt('Ma Bibliothèque', 'مكتبتي');
    $('hSub').textContent = tt('Mes résumés, au même endroit', 'ملخصاتي في مكان واحد');
    $('langBtn').textContent = SET.lang === 'ar' ? 'Français' : 'العربية';
    $('q').placeholder = tt('🔍 Rechercher un résumé…', '🔍 ابحثي عن ملخص…');
    $('fab').textContent = tt('＋ Ajouter', '＋ إضافة');
  }

  function render() {
    var c = { all: ITEMS.length, pdf: 0, img: 0, file: 0 };
    ITEMS.forEach(function (it) { c[it.kind] = (c[it.kind] || 0) + 1; });
    var ks = [['all', tt('Tout', 'الكل')], ['pdf', 'PDF'], ['img', tt('Images', 'صور')], ['file', tt('Fichiers', 'ملفات')]];
    $('chips').innerHTML = ks.map(function (k) {
      return '<button class="chip' + (U.kind === k[0] ? ' on' : '') + '" data-act="kind" data-k="' + k[0] + '">' + esc(k[1]) + '<b>' + c[k[0]] + '</b></button>';
    }).join('');

    var subs = subjects();
    if (U.subj && !subs.some(function (x) { return x.s === U.subj; })) U.subj = '';
    $('subjChips').hidden = !subs.length;
    $('subjChips').innerHTML = subs.length ? '<button class="chip' + (!U.subj ? ' on' : '') + '" data-act="subj" data-s="">' + tt('Toutes les matières', 'كل المواد') + '</button>' +
      subs.map(function (x) { return '<button class="chip' + (U.subj === x.s ? ' on' : '') + '" data-act="subj" data-s="' + esc(x.s) + '">' + esc(x.s) + '<b>' + x.n + '</b></button>'; }).join('') : '';

    var q = U.q.trim().toLowerCase();
    var list = ITEMS.filter(function (it) {
      if (U.kind !== 'all' && it.kind !== U.kind) return false;
      if (U.subj && it.subj !== U.subj) return false;
      if (q && (it.title + ' ' + (it.subj || '') + ' ' + (it.name || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) { return b.at - a.at; });

    if (!ITEMS.length) {
      $('list').innerHTML = '<div class="empty"><span class="big">📚</span>' +
        tt('Votre bibliothèque est vide.<br>Appuyez sur <b>＋ Ajouter</b> pour enregistrer vos résumés PDF, vos photos de résumés ou d\'autres fichiers.',
          'مكتبتك فارغة.<br>اضغطي على <b>＋ إضافة</b> لحفظ ملخصات PDF أو صور الملخصات أو ملفات أخرى.') + '</div>';
      return;
    }
    if (!list.length) { $('list').innerHTML = '<div class="empty">' + tt('Aucun résultat.', 'لا توجد نتائج.') + '</div>'; return; }

    $('list').innerHTML = '<div class="grid">' + list.map(card).join('') + '</div>';
    loadThumbs(list);
  }

  function card(it) {
    var th = THUMBS[it.id];
    var inner = th ? '<img src="' + th + '" alt="" loading="lazy">' : '<span class="big">' + kindEmoji(it.kind) + '</span>';
    return '<div class="it">' +
      '<button class="th" data-act="open" data-id="' + it.id + '" aria-label="' + esc(tt('Ouvrir', 'فتح')) + '" data-th="' + it.id + '">' + inner + '</button>' +
      '<span class="tag ' + it.kind + '">' + kindLabel(it.kind) + '</span>' +
      '<button class="more" data-act="menu" data-id="' + it.id + '" aria-label="' + esc(tt('Options', 'خيارات')) + '">⋯</button>' +
      '<button class="meta" data-act="open" data-id="' + it.id + '" style="text-align:start">' +
      '<div class="nm">' + esc(it.title) + '</div>' +
      '<div class="sm">' + (it.subj ? esc(it.subj) + ' · ' : '') + esc(fmtSizeL(it.size)) + '</div>' +
      '</button></div>';
  }

  /* aperçus : chargés depuis la base, ou créés s'ils manquent (anciennes fiches / échec) */
  var THUMB_BUSY = {};
  function loadThumbs(list) {
    list.forEach(function (it) {
      if (THUMBS[it.id] !== undefined || THUMB_BUSY[it.id]) return;
      THUMB_BUSY[it.id] = 1;
      getBlob('thumbs', it.id).then(function (b) {
        if (b) return b;
        if (it.kind === 'file') return null;
        return getBlob('blobs', it.id).then(function (fb) { return fb ? makeThumb(it.kind, fb) : null; }).then(function (nb) {
          if (nb) putThumb(it.id, nb).catch(function () { });
          return nb;
        });
      }).then(function (b) {
        THUMBS[it.id] = b ? URL.createObjectURL(b) : '';
        delete THUMB_BUSY[it.id];
        if (b) { var el = document.querySelector('[data-th="' + it.id + '"]'); if (el) el.innerHTML = '<img src="' + THUMBS[it.id] + '" alt="">'; }
      }).catch(function () { THUMBS[it.id] = ''; delete THUMB_BUSY[it.id]; });
    });
  }

  function canvasToBlob(cv) { return new Promise(function (ok) { cv.toBlob(function (b) { ok(b); }, 'image/jpeg', 0.75); }); }
  function makeThumb(kind, blob) {
    var W = 360;
    if (kind === 'img') {
      return new Promise(function (ok) {
        var url = URL.createObjectURL(blob), im = new Image();
        im.onload = function () {
          var r = Math.min(1, W / im.naturalWidth), cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round(im.naturalWidth * r)); cv.height = Math.max(1, Math.round(im.naturalHeight * r));
          cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
          URL.revokeObjectURL(url); canvasToBlob(cv).then(ok);
        };
        im.onerror = function () { URL.revokeObjectURL(url); ok(null); };
        im.src = url;
      });
    }
    if (kind === 'pdf') {
      return pdfLib().then(function (lib) {
        return blob.arrayBuffer().then(function (buf) { return lib.getDocument({ data: buf, isEvalSupported: false }).promise; });
      }).then(function (doc) {
        return doc.getPage(1).then(function (pg) {
          var v0 = pg.getViewport({ scale: 1 }), sc = W / v0.width, vp = pg.getViewport({ scale: sc });
          var cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
          var ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
          return pg.render({ canvasContext: ctx, viewport: vp }).promise.then(function () { doc.destroy(); return canvasToBlob(cv); });
        });
      }).catch(function () { return null; });
    }
    return Promise.resolve(null);
  }

  /* pdf.js chargé seulement quand on en a besoin */
  var PDFP = null;
  function pdfLib() {
    if (!PDFP) {
      PDFP = import(new URL('pdfjs/pdf.min.mjs', location.href).href).then(function (m) {
        m.GlobalWorkerOptions.workerSrc = new URL('pdfjs/pdf.worker.min.mjs', location.href).href;
        return m;
      });
      PDFP.catch(function () { PDFP = null; });
    }
    return PDFP;
  }

  /* espace utilisé dans le téléphone */
  function renderStore() {
    var tot = 0; ITEMS.forEach(function (it) { tot += it.size || 0; });
    var line = '<b>' + ITEMS.length + '</b> ' + tt(ITEMS.length > 1 ? 'éléments' : 'élément', 'عنصر') + ' · ' + esc(fmtSizeL(tot));
    $('store').innerHTML = line;
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then(function (e) {
        if (!e || !e.quota) return;
        var pc = Math.min(100, (e.usage || 0) / e.quota * 100);
        $('store').innerHTML = line + ' · ' + tt('espace libre ≈ ', 'المساحة المتاحة ≈ ') + esc(fmtSizeL(Math.max(0, e.quota - (e.usage || 0)))) +
          '<div class="bar"><i style="width:' + Math.max(1, pc).toFixed(1) + '%"></i></div>';
      }).catch(function () { });
    }
  }

  function refresh() {
    return getAllItems().then(function (a) { ITEMS = a; render(); renderStore(); }).catch(function (e) {
      $('list').innerHTML = '<div class="empty"><span class="big">⚠️</span>' + tt('Impossible d\'ouvrir la bibliothèque sur ce navigateur.', 'تعذّر فتح المكتبة على هذا المتصفح.') + '<br><small>' + esc(e && e.message) + '</small></div>';
    });
  }

  /* ---------- fenêtres + bouton retour Android ---------- */
  var LAYERS = [];   // fonctions de fermeture, la dernière ouverte en haut
  function pushLayer(closeFn) {
    LAYERS.push(closeFn);
    try { history.pushState({ bib: LAYERS.length }, ''); } catch (e) { }
  }
  function popLayer(fromHistory) {
    var fn = LAYERS.pop();
    if (fn) fn();
    if (!fromHistory) { try { history.back(); } catch (e) { } }
  }
  window.addEventListener('popstate', function () { if (LAYERS.length) popLayer(true); });

  function sheet(html) {
    if ($('ovl').innerHTML) { $('ovl').innerHTML = '<div class="ov" data-act="ovbg"><div class="sh" role="dialog" aria-modal="true">' + html + '</div></div>'; return; }
    $('ovl').innerHTML = '<div class="ov" data-act="ovbg"><div class="sh" role="dialog" aria-modal="true">' + html + '</div></div>';
    pushLayer(function () { $('ovl').innerHTML = ''; });
  }
  function closeSheet() { if ($('ovl').innerHTML) popLayer(false); }

  var TOAST_T = null, UNDO = null;
  function toast(msg, undoFn) {
    clearTimeout(TOAST_T); UNDO = undoFn || null;
    $('toast').innerHTML = '<div class="toast" role="status"><span>' + esc(msg) + '</span>' + (undoFn ? '<button data-act="undo">' + tt('Annuler', 'تراجع') + '</button>' : '') + '</div>';
    TOAST_T = setTimeout(function () { $('toast').innerHTML = ''; UNDO = null; }, undoFn ? 8000 : 3000);
  }

  /* ---------- ajout de fichiers ---------- */
  var PENDING = [];
  function datalist() {
    return '<datalist id="subjList">' + subjects().map(function (x) { return '<option value="' + esc(x.s) + '">'; }).join('') + '</datalist>';
  }
  function addSheet(files) {
    PENDING = files;
    var tot = 0; files.forEach(function (f) { tot += f.size; });
    var big = files.filter(function (f) { return f.size > 50 * 1024 * 1024; });
    var vid = files.some(function (f) { return /^video\//.test(f.type); });
    sheet('<h2>' + tt('Ajouter ' + files.length + (files.length > 1 ? ' fichiers' : ' fichier'), 'إضافة ' + files.length + (files.length > 1 ? ' ملفات' : ' ملف')) + ' · ' + esc(fmtSizeL(tot)) + '</h2>' +
      '<ul class="list-f">' + files.map(function (f) { return '<li>' + kindEmoji(kindOf(f)) + ' ' + esc(f.name) + ' <small>(' + esc(fmtSizeL(f.size)) + ')</small></li>'; }).join('') + '</ul>' +
      (big.length || vid ? '<div class="warn">⚠️ ' + tt('Fichier volumineux : il prendra beaucoup de place dans le téléphone. Pour les vidéos, il vaut mieux garder un lien (YouTube, Drive).',
        'ملف كبير: سيأخذ مساحة كبيرة في الهاتف. للفيديوهات، الأفضل حفظ رابط (يوتيوب، درايف).') + '</div>' : '') +
      (files.length === 1 ? '<label for="fTitle">' + tt('Titre', 'العنوان') + '</label><input type="text" id="fTitle" value="' + esc(baseName(files[0].name)) + '">' : '') +
      '<label for="fSubj">' + tt('Matière (facultatif)', 'المادة (اختياري)') + '</label>' +
      '<input type="text" id="fSubj" list="subjList" value="' + esc(U.subj) + '" placeholder="' + esc(tt('ex. Cardiologie', 'مثال: Cardiologie')) + '">' + datalist() +
      '<div class="btns"><button class="b sec" data-act="close">' + tt('Annuler', 'إلغاء') + '</button>' +
      '<button class="b pr" data-act="doAdd">' + tt('Enregistrer', 'حفظ') + '</button></div>');
  }

  function doAdd() {
    var files = PENDING; PENDING = [];
    var subj = ($('fSubj').value || '').trim().slice(0, 60);
    var title1 = $('fTitle') ? ($('fTitle').value || '').trim().slice(0, 120) : '';
    closeSheet();
    if (!files.length) return;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () { });
    var done = 0, fail = 0, now = Date.now();
    toast(tt('Enregistrement…', 'جارٍ الحفظ…'));
    var chain = Promise.resolve();
    files.forEach(function (f, i) {
      chain = chain.then(function () {
        var k = kindOf(f);
        var it = { id: uid(), kind: k, title: (files.length === 1 && title1) ? title1 : (baseName(f.name) || tt('Sans titre', 'بدون عنوان')), name: f.name || '', type: f.type || '', size: f.size || 0, subj: subj, at: now + i };
        /* on enregistre d'abord le fichier, l'aperçu ensuite (s'il échoue, le fichier reste sauvé) */
        return putItem(it, f, null).then(function () {
          done++;
          return makeThumb(k, f).then(function (th) { if (th) return putThumb(it.id, th); }).catch(function () { });
        }).catch(function () { fail++; });
      });
    });
    chain.then(function () {
      return refresh();
    }).then(function () {
      if (fail) toast(tt(fail + ' fichier(s) non enregistré(s) : espace insuffisant ?', 'تعذّر حفظ ' + fail + ' ملف: ربما المساحة غير كافية؟'));
      else toast(tt(done > 1 ? done + ' fichiers enregistrés ✓' : 'Fichier enregistré ✓', done > 1 ? 'تم حفظ ' + done + ' ملفات ✓' : 'تم حفظ الملف ✓'));
    });
  }

  /* ---------- menu d'un élément : modifier, partager, supprimer ---------- */
  function find(id) { for (var i = 0; i < ITEMS.length; i++) if (ITEMS[i].id === id) return ITEMS[i]; return null; }
  function menuSheet(id) {
    var it = find(id); if (!it) return;
    sheet('<h2>' + kindEmoji(it.kind) + ' ' + esc(it.title) + '</h2>' +
      '<p style="font-size:12px;color:var(--muted)">' + esc(it.name) + ' · ' + esc(fmtSizeL(it.size)) + ' · ' + tt('ajouté le ', 'أضيف في ') + esc(fmtDate(it.at)) + '</p>' +
      '<label for="eTitle">' + tt('Titre', 'العنوان') + '</label><input type="text" id="eTitle" value="' + esc(it.title) + '">' +
      '<label for="eSubj">' + tt('Matière', 'المادة') + '</label><input type="text" id="eSubj" list="subjList" value="' + esc(it.subj || '') + '">' + datalist() +
      '<div class="btns"><button class="b pr full" data-act="saveEdit" data-id="' + it.id + '">' + tt('Enregistrer les modifications', 'حفظ التعديلات') + '</button>' +
      '<button class="b sec" data-act="share" data-id="' + it.id + '">' + tt('↗ Partager / Ouvrir avec…', '↗ مشاركة / فتح بـ…') + '</button>' +
      '<button class="b sec" data-act="download" data-id="' + it.id + '">' + tt('⬇ Télécharger', '⬇ تنزيل') + '</button>' +
      '<button class="b dng full" data-act="askDel" data-id="' + it.id + '">' + tt('🗑 Supprimer', '🗑 حذف') + '</button></div>');
  }
  function saveEdit(id) {
    var it = find(id); if (!it) return;
    var t = ($('eTitle').value || '').trim().slice(0, 120), s = ($('eSubj').value || '').trim().slice(0, 60);
    var n = {}; for (var k in it) n[k] = it[k];
    n.title = t || it.title; n.subj = s;
    tx(['items'], 'readwrite', function (x) { x.objectStore('items').put(n); }).then(function () {
      closeSheet(); return refresh();
    }).then(function () { toast(tt('Modifié ✓', 'تم التعديل ✓')); }).catch(function () { toast(tt('Erreur d\'enregistrement', 'خطأ في الحفظ')); });
  }
  function askDel(id) {
    var it = find(id); if (!it) return;
    sheet('<h2>' + tt('Supprimer ce résumé ?', 'حذف هذا الملخص؟') + '</h2>' +
      '<p><b>' + esc(it.title) + '</b> (' + esc(fmtSizeL(it.size)) + ')</p>' +
      '<p style="font-size:12.5px;color:var(--muted)">' + tt('Vous pourrez annuler pendant quelques secondes juste après.', 'يمكنك التراجع خلال ثوانٍ بعد الحذف.') + '</p>' +
      '<div class="btns"><button class="b sec" data-act="close">' + tt('Garder', 'إبقاء') + '</button>' +
      '<button class="b dng" data-act="doDel" data-id="' + it.id + '">' + tt('Supprimer', 'حذف') + '</button></div>');
  }
  function doDel(id) {
    var it = find(id); if (!it) return;
    closeSheet();
    /* on garde une copie en mémoire pour « Annuler » */
    Promise.all([getBlob('blobs', id), getBlob('thumbs', id)]).then(function (r) {
      var keep = { it: it, blob: r[0], thumb: r[1] };
      return delItem(id).then(function () {
        if (THUMBS[id]) { try { URL.revokeObjectURL(THUMBS[id]); } catch (e) { } }
        delete THUMBS[id];
        return refresh();
      }).then(function () {
        toast(tt('Supprimé', 'تم الحذف'), function () {
          putItem(keep.it, keep.blob, keep.thumb).then(refresh).then(function () { toast(tt('Restauré ✓', 'تمت الاستعادة ✓')); });
        });
      });
    }).catch(function () { toast(tt('Erreur de suppression', 'خطأ في الحذف')); });
  }

  function fileFor(it) {
    return getBlob('blobs', it.id).then(function (b) {
      if (!b) throw new Error('missing');
      var nm = it.name || (it.title + (it.kind === 'pdf' ? '.pdf' : ''));
      try { return new File([b], nm, { type: it.type || b.type || 'application/octet-stream' }); } catch (e) { b.name = nm; return b; }
    });
  }
  function download(it) {
    fileFor(it).then(function (f) {
      var url = URL.createObjectURL(f), a = document.createElement('a');
      a.href = url; a.download = f.name || it.title; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    }).catch(function () { toast(tt('Fichier introuvable', 'الملف غير موجود')); });
  }
  function share(it) {
    fileFor(it).then(function (f) {
      if (navigator.canShare && navigator.share && navigator.canShare({ files: [f] })) {
        return navigator.share({ files: [f], title: it.title }).catch(function () { });
      }
      download(it);
    }).catch(function () { toast(tt('Fichier introuvable', 'الملف غير موجود')); });
  }

  /* ---------- visionneuse ---------- */
  var VIEW = null; // {it, url, doc, zoom, obs}
  function openViewer(id) {
    var it = find(id); if (!it) return;
    if (it.kind === 'file') { menuSheet(id); return; }
    VIEW = { it: it, url: null, doc: null, zoom: 1, obs: null, rendered: {} };
    $('viewer').innerHTML = '<div class="vw"><div class="bar">' +
      '<button class="ib back" data-act="vclose" aria-label="' + esc(tt('Retour', 'رجوع')) + '">←</button>' +
      '<div class="t">' + esc(it.title) + '</div>' +
      (it.kind === 'pdf' ? '<button class="ib" data-act="zoom" data-z="-1" aria-label="' + esc(tt('Réduire', 'تصغير')) + '">−</button><button class="ib" data-act="zoom" data-z="1" aria-label="' + esc(tt('Agrandir', 'تكبير')) + '">＋</button>' :
        '<button class="ib" data-act="imgzoom" aria-label="' + esc(tt('Zoom', 'تكبير')) + '">⤢</button>') +
      '<button class="ib" data-act="share" data-id="' + it.id + '" aria-label="' + esc(tt('Partager', 'مشاركة')) + '">↗</button>' +
      '</div><div class="body' + (it.kind === 'img' ? ' imgv' : '') + '" id="vbody"><div class="msg">' + tt('Chargement…', 'جارٍ التحميل…') + '</div></div><div id="pgind" class="pgind" hidden></div></div>';
    pushLayer(closeViewer);
    getBlob('blobs', id).then(function (b) {
      if (!VIEW || VIEW.it !== it) return;
      if (!b) throw new Error('missing');
      if (it.kind === 'img') {
        VIEW.url = URL.createObjectURL(b);
        $('vbody').innerHTML = '<img src="' + VIEW.url + '" alt="' + esc(it.title) + '">';
        return;
      }
      return pdfLib().then(function (lib) {
        return b.arrayBuffer().then(function (buf) { return lib.getDocument({ data: buf, isEvalSupported: false }).promise; });
      }).then(function (doc) {
        if (!VIEW || VIEW.it !== it) { doc.destroy(); return; }
        VIEW.doc = doc; layoutPdf();
      });
    }).catch(function () {
      if (!VIEW || VIEW.it !== it) return;
      $('vbody').innerHTML = '<div class="msg">' + tt('Impossible d\'afficher ce fichier ici.', 'تعذّر عرض هذا الملف هنا.') +
        '<br><button class="b pr" data-act="share" data-id="' + it.id + '">' + tt('Ouvrir avec une autre application', 'فتحه بتطبيق آخر') + '</button></div>';
    });
  }
  function closeViewer() {
    if (!VIEW) return;
    if (VIEW.obs) VIEW.obs.disconnect();
    if (VIEW.doc) { try { VIEW.doc.destroy(); } catch (e) { } }
    if (VIEW.url) URL.revokeObjectURL(VIEW.url);
    VIEW = null; $('viewer').innerHTML = '';
  }

  /* PDF : on place des pages vides à la bonne taille, puis on dessine seulement celles qui sont visibles */
  function layoutPdf() {
    var v = VIEW, doc = v.doc, body = $('vbody');
    var avail = Math.max(200, body.clientWidth - 16) * v.zoom;
    v.rendered = {};
    if (v.obs) v.obs.disconnect();
    doc.getPage(1).then(function (p1) {
      if (VIEW !== v) return;
      var vp1 = p1.getViewport({ scale: 1 }), ratio = vp1.height / vp1.width;
      var h = '';
      for (var i = 1; i <= doc.numPages; i++) h += '<div class="pg" data-p="' + i + '" style="width:' + Math.round(avail) + 'px;height:' + Math.round(avail * ratio) + 'px"><span class="n">' + i + '</span></div>';
      body.innerHTML = '<div class="pages" style="' + (v.zoom > 1 ? 'align-items:flex-start;padding-inline:8px;width:max-content;min-width:100%' : '') + '">' + h + '</div>';
      v.obs = new IntersectionObserver(function (ents) {
        ents.forEach(function (en) { if (en.isIntersecting) drawPage(v, +en.target.getAttribute('data-p'), en.target, avail); });
        updatePgInd(v);
      }, { root: body, rootMargin: '600px 0px' });
      body.querySelectorAll('.pg').forEach(function (el) { v.obs.observe(el); });
      body.onscroll = function () { updatePgInd(v); };
      updatePgInd(v);
    });
  }
  function drawPage(v, n, el, avail) {
    if (v.rendered[n] || VIEW !== v) return;
    v.rendered[n] = 1;
    v.doc.getPage(n).then(function (pg) {
      if (VIEW !== v) return;
      var vp0 = pg.getViewport({ scale: 1 }), dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      var sc = avail / vp0.width, vp = pg.getViewport({ scale: sc * dpr });
      el.style.height = Math.round(avail * vp0.height / vp0.width) + 'px';
      var cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      return pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise.then(function () { if (VIEW === v) el.insertBefore(cv, el.firstChild); });
    }).catch(function () { v.rendered[n] = 0; });
  }
  function updatePgInd(v) {
    var ind = $('pgind'), body = $('vbody'); if (!ind || !body || VIEW !== v || !v.doc) return;
    var mid = body.scrollTop + body.clientHeight / 2, cur = 1;
    body.querySelectorAll('.pg').forEach(function (el) { if (el.offsetTop <= mid) cur = +el.getAttribute('data-p'); });
    ind.hidden = false; ind.textContent = cur + ' / ' + v.doc.numPages;
  }
  function zoomPdf(dir) {
    var v = VIEW; if (!v || !v.doc) return;
    var steps = [1, 1.5, 2, 3], i = steps.indexOf(v.zoom);
    i = Math.max(0, Math.min(steps.length - 1, i + dir));
    if (steps[i] === v.zoom) return;
    var body = $('vbody'), frac = body.scrollHeight ? body.scrollTop / body.scrollHeight : 0;
    v.zoom = steps[i]; layoutPdf();
    setTimeout(function () { body.scrollTop = frac * body.scrollHeight; }, 60);
  }

  /* ---------- clics (un seul gestionnaire) ---------- */
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act]'); if (!el) return;
    var a = el.getAttribute('data-act'), id = el.getAttribute('data-id');
    if (a === 'ovbg') { if (ev.target === el) closeSheet(); return; }
    if (a === 'lang') { SET.lang = SET.lang === 'ar' ? 'fr' : 'ar'; saveSet(); applyLang(); render(); renderStore(); }
    else if (a === 'add') { $('fileIn').value = ''; $('fileIn').click(); }
    else if (a === 'doAdd') doAdd();
    else if (a === 'close') closeSheet();
    else if (a === 'kind') { U.kind = el.getAttribute('data-k'); render(); }
    else if (a === 'subj') { U.subj = el.getAttribute('data-s'); render(); }
    else if (a === 'open') openViewer(id);
    else if (a === 'menu') menuSheet(id);
    else if (a === 'saveEdit') saveEdit(id);
    else if (a === 'askDel') askDel(id);
    else if (a === 'doDel') doDel(id);
    else if (a === 'undo') { var f = UNDO; UNDO = null; $('toast').innerHTML = ''; if (f) f(); }
    else if (a === 'share') { var it = find(id); if (it) share(it); }
    else if (a === 'download') { var it2 = find(id); if (it2) download(it2); }
    else if (a === 'vclose') { if (VIEW) popLayer(false); }
    else if (a === 'zoom') zoomPdf(+el.getAttribute('data-z'));
    else if (a === 'imgzoom') { var b = $('vbody'); if (b) b.classList.toggle('zoom'); }
  });
  $('fileIn').addEventListener('change', function () {
    var fs = Array.prototype.slice.call(this.files || []);
    if (fs.length) addSheet(fs);
  });
  $('q').addEventListener('input', function () { U.q = this.value; render(); });

  applyLang();
  refresh();
})();
