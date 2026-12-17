/* Ma Bibliothèque : bibliothèque médicale personnelle (matières → dossiers → fichiers), gardée dans le téléphone (IndexedDB).
   Application indépendante : ses propres données, son propre dépôt.
   Stockage : base IndexedDB « bib_v1 » (version 2) :
     items   = fiche de chaque fichier {id, kind:'pdf'|'img'|'file', title, name, type, size, folder, fav, subj, at, op (dernière ouverture), pg (dernière page lue)}
     folders = dossiers {id, parent (null = matière), name, emoji, color, img (0/1), sys ('' ou 'images','resumes','cours','audios','examens','liens','videos','notes','fav'), order, at}
     blobs   = le fichier lui-même (clé = id de l'item)
     thumbs  = petites images d'aperçu (clé = id de l'item, ou 'f_'+id du dossier pour l'image d'un dossier)
   Réglages : localStorage « bib_set » {lang, name, seeded, last}.
   Anciennes données (version 1, sans dossiers) : chaque fichier est rangé automatiquement dans la matière écrite dans « subj ». */
(function () {
  'use strict';

  /* ---------- réglages et traduction ---------- */
  var SET = { lang: 'fr', name: '', seeded: 0, last: '' };
  try {
    var s0 = JSON.parse(localStorage.getItem('bib_set') || '{}') || {};
    if (s0.lang === 'fr' || s0.lang === 'ar') SET.lang = s0.lang;
    if (typeof s0.name === 'string') SET.name = s0.name.slice(0, 40);
    if (s0.seeded) SET.seeded = 1;
    if (typeof s0.last === 'string') SET.last = s0.last;
  } catch (e) { }
  function saveSet() { try { localStorage.setItem('bib_set', JSON.stringify(SET)); } catch (e) { } }
  function tt(fr, ar) { return SET.lang === 'ar' ? ar : fr; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(id) { return document.getElementById(id); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  /* ---------- couleurs, icônes, contenu de départ ---------- */
  var COLORS = {
    rose: ['#FFB0C4', '#F2547D'], rouge: ['#FF9C9C', '#E5484D'], orange: ['#FFCB91', '#F59A3C'], jaune: ['#FFE38F', '#F2B824'],
    vert: ['#A6E6BE', '#3DB872'], menthe: ['#A8EDDF', '#2FBFA2'], bleu: ['#A9CFFF', '#5C9DF0'], violet: ['#CDBBFF', '#8E6BE8'],
    lilas: ['#EBC8F7', '#B57AD8'], gris: ['#D3DBEA', '#8A9BB8']
  };
  var EMOJIS = ['🫀', '🫁', '🧠', '🩺', '🤰', '👶', '🍽️', '🫘', '🦋', '🦠', '🩸', '💭', '🏥', '🦴', '👁️', '👂', '🦷', '💊', '💉', '🧬', '🔬',
    '🖼️', '📝', '📖', '🎙️', '📋', '🔗', '🎬', '🗒️', '⭐', '📚', '📁', '📌', '❤️', '🌸', '🎓', '✅', '🧪', '🩻', '🩹', '🌡️', '📊'];
  var SUBJECTS = [
    ['Cardiologie', '🫀', 'rouge'], ['Pneumologie', '🫁', 'bleu'], ['Médecine générale', '🩺', 'menthe'], ['Neurologie', '🧠', 'violet'],
    ['Gynécologie-Obstétrique', '🤰', 'orange'], ['Pédiatrie', '👶', 'jaune'], ['Gastro-entérologie', '🍽️', 'vert'], ['Néphrologie', '🫘', 'rose'],
    ['Endocrinologie', '🦋', 'lilas'], ['Infectiologie', '🦠', 'menthe'], ['Hématologie', '🩸', 'rouge'], ['Psychiatrie', '💭', 'violet'],
    ['Chirurgie générale', '🏥', 'bleu'], ['Anatomie', '🦴', 'gris']
  ];
  var SUBS = [
    ['images', 'Images', '🖼️', 'bleu'], ['resumes', 'Résumés', '📝', 'rose'], ['cours', 'Cours officiels', '📖', 'vert'],
    ['audios', 'Audios', '🎙️', 'violet'], ['examens', 'Examens', '📋', 'orange'], ['liens', 'Liens utiles', '🔗', 'menthe'],
    ['videos', 'Vidéos', '🎬', 'lilas'], ['notes', 'Mes notes', '🗒️', 'vert'], ['fav', 'Favoris', '⭐', 'jaune']
  ];
  function mkSubject(name, emoji, color, order) {
    var t = Date.now(), s = { id: uid(), parent: null, name: name, emoji: emoji, color: color, img: 0, sys: '', order: order, at: t };
    var out = [s];
    SUBS.forEach(function (x, i) { out.push({ id: uid(), parent: s.id, name: x[1], emoji: x[2], color: x[3], img: 0, sys: x[0], order: i, at: t }); });
    return out;
  }

  /* ---------- base de données IndexedDB ---------- */
  var DBP = null;
  function db() {
    if (DBP) return DBP;
    DBP = new Promise(function (ok, ko) {
      if (!window.indexedDB) { ko(new Error('no-idb')); return; }
      var r = indexedDB.open('bib_v1', 2);
      r.onupgradeneeded = function () {
        var d = r.result;
        if (!d.objectStoreNames.contains('items')) d.createObjectStore('items', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');
        if (!d.objectStoreNames.contains('thumbs')) d.createObjectStore('thumbs');
        if (!d.objectStoreNames.contains('folders')) d.createObjectStore('folders', { keyPath: 'id' });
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
  function getAll(store) { var res = []; return tx([store], 'readonly', function (t) { var r = t.objectStore(store).getAll(); r.onsuccess = function () { res = r.result || []; }; }).then(function () { return res; }); }
  function getBlob(store, id) { var res = null; return tx([store], 'readonly', function (t) { var r = t.objectStore(store).get(id); r.onsuccess = function () { res = r.result || null; }; }).then(function () { return res; }); }
  function putItem(it, blob, thumb) {
    return tx(['items', 'blobs', 'thumbs'], 'readwrite', function (t) {
      t.objectStore('items').put(it);
      if (blob) t.objectStore('blobs').put(blob, it.id);
      if (thumb) t.objectStore('thumbs').put(thumb, it.id);
    });
  }
  function putRecs(store, list) { return tx([store], 'readwrite', function (t) { var o = t.objectStore(store); list.forEach(function (x) { o.put(x); }); }); }
  function putThumb(key, b) { return tx(['thumbs'], 'readwrite', function (t) { t.objectStore('thumbs').put(b, key); }); }
  function delThumb(key) { return tx(['thumbs'], 'readwrite', function (t) { t.objectStore('thumbs').delete(key); }); }

  /* ---------- données en mémoire ---------- */
  var ITEMS = [], FOLDERS = [];
  var FMAP = {};
  var THUMBS = {};   // clé -> URL d'aperçu ('' = aucun)
  function idx() { FMAP = {}; FOLDERS.forEach(function (f) { FMAP[f.id] = f; }); }
  function find(id) { for (var i = 0; i < ITEMS.length; i++) if (ITEMS[i].id === id) return ITEMS[i]; return null; }
  function sortF(a, b) { return (a.order || 0) - (b.order || 0) || a.name.localeCompare(b.name, 'fr'); }
  function kids(pid) { return FOLDERS.filter(function (f) { return (f.parent || null) === (pid || null); }).sort(sortF); }
  function subjectsList() { return kids(null); }
  function subtree(fid) {
    var out = {}, st = [fid];
    while (st.length) { var x = st.pop(); if (out[x]) continue; out[x] = 1; FOLDERS.forEach(function (f) { if (f.parent === x) st.push(f.id); }); }
    return out;
  }
  function itemsDeep(fid) { var s = subtree(fid); return ITEMS.filter(function (it) { return s[it.folder]; }); }
  function itemsIn(fid) { var f = FMAP[fid]; if (f && f.sys === 'fav') return itemsDeep(f.parent || fid).filter(function (it) { return it.fav; }); return ITEMS.filter(function (it) { return it.folder === fid; }); }
  function topOf(fid) { var f = FMAP[fid], g = 0; while (f && f.parent && FMAP[f.parent] && g++ < 50) f = FMAP[f.parent]; return f; }
  function pathOf(fid) { var p = [], f = FMAP[fid], g = 0; while (f && g++ < 50) { p.unshift(f); f = f.parent ? FMAP[f.parent] : null; } return p; }
  function depth(f) { return pathOf(f.id).length - 1; }

  /* range les anciens fichiers et prépare les matières la première fois */
  function ensureStructure() {
    var newF = [], chg = [];
    if (!FOLDERS.length && !SET.seeded) {
      SUBJECTS.forEach(function (s, i) { newF = newF.concat(mkSubject(s[0], s[1], s[2], i)); });
      FOLDERS = FOLDERS.concat(newF);
    }
    SET.seeded = 1; saveSet();
    idx();
    ITEMS.forEach(function (it) {
      if (it.folder && FMAP[it.folder] && FMAP[it.folder].sys !== 'fav') return;
      var sname = (it.subj || '').trim() || 'Non classé';
      var subj = null;
      subjectsList().forEach(function (s) { if (!subj && s.name.toLowerCase() === sname.toLowerCase()) subj = s; });
      if (!subj) {
        var made = mkSubject(sname, sname === 'Non classé' ? '📥' : '📚', sname === 'Non classé' ? 'gris' : 'rose', subjectsList().length + 1);
        FOLDERS = FOLDERS.concat(made); newF = newF.concat(made); idx(); subj = made[0];
      }
      var want = it.kind === 'img' ? 'images' : 'resumes', dest = subj;
      kids(subj.id).forEach(function (k) { if (k.sys === want) dest = k; });
      it.folder = dest.id; chg.push(it);
    });
    var p = [];
    if (newF.length) p.push(putRecs('folders', newF));
    if (chg.length) p.push(putRecs('items', chg));
    return Promise.all(p);
  }

  /* ---------- formats ---------- */
  function kindOf(f) {
    var ty = (f.type || '').toLowerCase(), nm = (f.name || '').toLowerCase();
    if (ty === 'application/pdf' || /\.pdf$/.test(nm)) return 'pdf';
    if (/^image\//.test(ty) || /\.(jpe?g|png|webp|gif|heic|heif|bmp)$/.test(nm)) return 'img';
    return 'file';
  }
  function fmtSize(n) {
    var s;
    if (!n) s = '0 o';
    else if (n < 1024) s = n + ' o';
    else if (n < 1048576) s = Math.round(n / 1024) + ' Ko';
    else if (n < 1073741824) s = (n / 1048576).toFixed(n < 10485760 ? 1 : 0).replace('.', ',') + ' Mo';
    else s = (n / 1073741824).toFixed(1).replace('.', ',') + ' Go';
    return SET.lang === 'ar' ? s.replace(' Ko', ' ك.ب').replace(' Mo', ' م.ب').replace(' Go', ' ج.ب').replace(' o', ' ب') : s;
  }
  function fmtDate(ts) { try { return new Date(ts).toLocaleDateString(SET.lang === 'ar' ? 'ar-DZ' : 'fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }); } catch (e) { return ''; } }
  function kindEmoji(k) { return k === 'pdf' ? '📄' : k === 'img' ? '🖼️' : '📁'; }
  function baseName(n) { return String(n || '').replace(/\.[a-z0-9]{1,5}$/i, ''); }
  function nFiles(n) { return n + ' ' + tt(n > 1 ? 'fichiers' : 'fichier', 'ملف'); }
  function nItems(n) { return n + ' ' + tt(n > 1 ? 'éléments' : 'élément', 'عنصر'); }
  function nFolders(n) { return n + ' ' + tt(n > 1 ? 'dossiers' : 'dossier', 'مجلد'); }

  /* ---------- dessins ---------- */
  function folderArt(f, cls) {
    var c = COLORS[f.color] || COLORS.rose, key = 'f_' + f.id, im = f.img && THUMBS[key];
    return '<div class="fd ' + (cls || '') + '" style="--c1:' + c[0] + ';--c2:' + c[1] + '"><div class="bk"></div><div class="pp"></div><div class="fr" data-fimg="' + f.id + '">' +
      (im ? '<img src="' + im + '" alt="">' : esc(f.emoji || '📁')) + '</div></div>';
  }
  function folderCount(f) {
    if (f.sys === 'fav') return nFiles(itemsIn(f.id).length);
    if (!f.parent) return nItems(itemsDeep(f.id).length);
    return nFiles(itemsDeep(f.id).length);
  }
  function tile(f) {
    return '<button class="ftile" data-act="openF" data-id="' + f.id + '">' + folderArt(f) +
      '<div class="nm">' + esc(f.name) + '</div><div class="ct">' + folderCount(f) + '</div></button>';
  }
  function addTile(label) { return '<button class="ftile add" data-act="newFolder"><span class="plus">＋</span><span class="nm">' + label + '</span></button>'; }
  function row(it, showPath) {
    var th = THUMBS[it.id], inner;
    if (th) inner = '<img src="' + th + '" alt="">';
    else if (it.kind === 'pdf') inner = '<span class="pd">PDF</span>';
    else inner = kindEmoji(it.kind);
    var where = '';
    if (showPath) { var p = pathOf(it.folder); where = p.map(function (x) { return x.name; }).join(' › ') + ' · '; }
    return '<div class="row"><button class="op" data-act="open" data-id="' + it.id + '"><span class="th ' + it.kind + '" data-th="' + it.id + '">' + inner + '</span>' +
      '<span class="tx"><span class="nm">' + (it.fav ? '<span style="color:#F2B824">★</span> ' : '') + esc(it.title) + '</span>' +
      '<span class="sm">' + esc(where) + esc(fmtSize(it.size)) + ' • ' + esc(fmtDate(it.at)) + '</span></span></button>' +
      '<button class="mn" data-act="menu" data-id="' + it.id + '" aria-label="' + esc(tt('Options', 'خيارات')) + '">⋮</button></div>';
  }
  function rowsHtml(list, showPath, keepOrder) {
    if (!keepOrder) list = list.slice().sort(function (a, b) { return b.at - a.at; });
    var h = '<div class="rows">' + list.map(function (it) { return row(it, showPath); }).join('') + '</div>';
    setTimeout(function () { loadThumbs(list); }, 0);
    return h;
  }

  /* ---------- navigation ---------- */
  var U = { tab: 'home', folder: null, q: '', fq: '', kind: 'all', fsearch: false, rec: '' };
  var FSTACK = [];   // dossiers précédents (pour le bouton retour)
  var SKIPPOP = 0;
  function openFolder(id) {
    FSTACK.push(U.folder); U.folder = id; U.kind = 'all'; U.fq = ''; U.fsearch = false;
    try { history.pushState({ bibf: 1 }, ''); } catch (e) { }
    render(); window.scrollTo(0, 0);
  }
  function goTab(tab) {
    var n = FSTACK.length;
    U.tab = tab; U.folder = null; U.q = ''; FSTACK = [];
    if (n) { SKIPPOP++; try { history.go(-n); } catch (e) { SKIPPOP--; } }
    render(); window.scrollTo(0, 0);
  }
  window.addEventListener('popstate', function () {
    if (SKIPPOP > 0) { SKIPPOP--; return; }
    if (LAYERS.length) { popLayer(true); return; }
    if (FSTACK.length) { U.folder = FSTACK.pop(); U.kind = 'all'; U.fq = ''; U.fsearch = false; render(); }
  });

  /* ---------- affichage ---------- */
  function applyLang() {
    var h = document.documentElement;
    h.lang = SET.lang; h.dir = SET.lang === 'ar' ? 'rtl' : 'ltr';
    document.title = tt('Ma Bibliothèque', 'مكتبتي');
  }
  function renderNav() {
    var t = U.folder ? 'etudes' : U.tab;
    var tabs = [['home', '🏠', tt('Accueil', 'الرئيسية')], ['etudes', '📂', tt('Mes Études', 'دراستي')], ['fav', '⭐', tt('Favoris', 'المفضلة')], ['prof', '👤', tt('Profil', 'حسابي')]];
    $('nav').innerHTML = tabs.map(function (x) { return '<button class="' + (t === x[0] ? 'on' : '') + '" data-act="tab" data-t="' + x[0] + '"><span class="ic">' + x[1] + '</span>' + esc(x[2]) + '</button>'; }).join('');
  }
  function render() {
    renderNav();
    var h;
    if (U.folder) h = folderView();
    else if (U.tab === 'etudes') h = etudesView();
    else if (U.tab === 'fav') h = favView();
    else if (U.tab === 'prof') h = profView();
    else h = homeView();
    $('app').innerHTML = h;
    $('fab').hidden = U.tab === 'prof' && !U.folder;
    if (U.tab === 'prof' && !U.folder) renderStore();
    loadFolderImgs();
  }

  function homeView() {
    var name = SET.name ? ' ' + SET.name : '';
    var h = '<div class="hdr"><span class="ib"></span><span class="t"></span><button class="ib soft" data-act="tab" data-t="prof" aria-label="' + esc(tt('Réglages', 'الإعدادات')) + '">⚙️</button></div>' +
      '<div class="hero"><div class="art" aria-hidden="true">' +
      '<span style="left:8px;top:54px;font-size:40px">🌷</span><span style="right:6px;top:50px;font-size:42px">🌿</span>' +
      '<span style="left:50%;transform:translateX(-50%);top:46px;font-size:68px">📚</span>' +
      '<span style="left:50%;transform:translateX(-50%) rotate(-8deg);top:0;font-size:60px">🎓</span>' +
      '<span style="right:46px;top:16px;font-size:20px">💗</span><span style="left:44px;top:24px;font-size:16px">✨</span></div>' +
      '<h1>' + esc(tt('Bonjour', 'مرحبًا') + name) + ' 👋</h1><div class="tag">' + esc(tt('Apprendre • Réviser • Réussir', 'تعلّم • راجع • انجح')) + ' 💗</div></div>' +
      '<label class="search"><span>🔍</span><input id="q" type="search" autocomplete="off" value="' + esc(U.q) + '" placeholder="' + esc(tt('Rechercher un fichier…', 'ابحثي عن ملف…')) + '"></label>';
    if (U.q.trim()) return h + '<div id="results">' + searchResults(U.q, null) + '</div>';
    var subs = subjectsList();
    h += '<div class="sec"><h2>' + tt('Mes matières', 'موادي') + '</h2><button data-act="tab" data-t="etudes">' + tt('Voir tout', 'عرض الكل') + '</button></div>' +
      '<div class="fgrid">' + subs.slice(0, 5).map(tile).join('') + addTile(tt('Ajouter une matière', 'إضافة مادة')) + '</div>' +
      '<div class="sec"><h2>' + tt('Raccourcis', 'اختصارات') + '</h2></div>' +
      '<div class="fgrid">' +
      '<button class="short" style="background:#EFE9FF" data-act="openF" data-id="k:pdf"><span class="e">📄</span>' + tt('Mes PDF', 'ملفات PDF') + '</button>' +
      '<button class="short" style="background:#E2F5EC" data-act="openF" data-id="k:img"><span class="e">🖼️</span>' + tt('Mes Images', 'صوري') + '</button>' +
      '<button class="short" style="background:#E5F0FF" data-act="openF" data-id="k:file"><span class="e">📁</span>' + tt('Mes fichiers', 'ملفاتي') + '</button>' +
      '</div>';
    if (ITEMS.length) {
      var hasOp = ITEMS.some(function (it) { return it.op; }), mode = U.rec || (hasOp ? 'op' : 'at');
      var rec = ITEMS.filter(function (it) { return mode === 'at' || it.op; }).sort(function (a, b) { return mode === 'op' ? b.op - a.op : b.at - a.at; }).slice(0, 4);
      h += '<div class="sec"><h2>' + tt('Récents', 'الأخيرة') + '</h2></div><div class="chips">' +
        '<button class="chip' + (mode === 'op' ? ' on' : '') + '" data-act="rec" data-r="op">' + tt('Ouverts récemment', 'فُتحت مؤخرًا') + '</button>' +
        '<button class="chip' + (mode === 'at' ? ' on' : '') + '" data-act="rec" data-r="at">' + tt('Ajoutés récemment', 'أضيفت مؤخرًا') + '</button></div>' +
        (rec.length ? rowsHtml(rec, true, mode) : '<div class="empty" style="padding:14px">' + tt('Aucun fichier ouvert pour l\'instant.', 'لم تفتحي أي ملف بعد.') + '</div>');
    }
    return h;
  }

  function searchResults(q, inFolder) {
    q = q.trim().toLowerCase();
    var scope = inFolder ? subtree(inFolder) : null;
    var fs = FOLDERS.filter(function (f) { return f.sys !== 'fav' && (!scope || (scope[f.id] && f.id !== inFolder)) && f.name.toLowerCase().indexOf(q) >= 0; });
    var its = ITEMS.filter(function (it) {
      if (scope && !scope[it.folder]) return false;
      var p = pathOf(it.folder).map(function (x) { return x.name; }).join(' ');
      return (it.title + ' ' + (it.name || '') + ' ' + p).toLowerCase().indexOf(q) >= 0;
    });
    if (!fs.length && !its.length) return '<div class="empty">' + tt('Aucun résultat.', 'لا توجد نتائج.') + '</div>';
    var h = '';
    if (fs.length) h += '<div class="sec"><h2>' + tt('Dossiers', 'المجلدات') + '</h2></div><div class="rows">' + fs.slice(0, 30).map(function (f) {
      var p = pathOf(f.id); p.pop();
      return '<div class="row frow"><button class="op" data-act="openF" data-id="' + f.id + '">' + folderArt(f, 'sm') + '<span class="tx"><span class="nm">' + esc(f.name) + '</span><span class="sm">' + esc(p.map(function (x) { return x.name; }).join(' › ') || tt('Matière', 'مادة')) + ' · ' + folderCount(f) + '</span></span></button></div>';
    }).join('') + '</div>';
    if (its.length) h += '<div class="sec"><h2>' + tt('Fichiers', 'الملفات') + '</h2></div>' + rowsHtml(its, true);
    return h;
  }

  function etudesView() {
    var subs = subjectsList();
    return '<div class="hdr"><span class="ib"></span><span class="t">' + tt('Mes Études', 'دراستي') + '</span><span class="ib"></span></div>' +
      '<div class="fgrid">' + subs.map(tile).join('') + addTile(tt('Ajouter une matière', 'إضافة مادة')) + '</div>';
  }

  function favView() {
    var l = ITEMS.filter(function (it) { return it.fav; });
    return '<div class="hdr"><span class="ib"></span><span class="t">⭐ ' + tt('Favoris', 'المفضلة') + '</span><span class="ib"></span></div>' +
      (l.length ? rowsHtml(l, true) : '<div class="empty"><span class="big">⭐</span>' + tt('Aucun favori pour l\'instant.<br>Dans le menu ⋮ d\'un fichier, choisissez « Ajouter aux favoris ».', 'لا توجد مفضلة بعد.<br>من القائمة ⋮ لأي ملف، اختاري «إضافة إلى المفضلة».') + '</div>');
  }

  function profView() {
    return '<div class="hdr"><span class="ib"></span><span class="t">👤 ' + tt('Profil', 'حسابي') + '</span><span class="ib"></span></div>' +
      '<div class="card"><h3>' + tt('Mon prénom', 'اسمي') + '</h3><input type="text" id="pName" maxlength="40" value="' + esc(SET.name) + '" placeholder="' + esc(tt('ex. Ibtissem', 'مثال: Ibtissem')) + '"></div>' +
      '<div class="card"><h3>' + tt('Langue', 'اللغة') + '</h3><div class="seg"><button class="' + (SET.lang === 'fr' ? 'on' : '') + '" data-act="setLang" data-l="fr">Français</button><button class="' + (SET.lang === 'ar' ? 'on' : '') + '" data-act="setLang" data-l="ar">العربية</button></div></div>' +
      '<div class="card"><h3>' + tt('Espace utilisé', 'المساحة المستعملة') + '</h3><div class="store" id="store"></div></div>' +
      '<div class="card" style="font-size:12.5px;color:var(--muted);line-height:1.6">🔒 ' + tt('Vos fichiers sont enregistrés uniquement dans ce téléphone (pas sur Internet). Si vous effacez les données du navigateur, ils seront perdus. Une sauvegarde sera ajoutée bientôt.', 'ملفاتك محفوظة في هذا الهاتف فقط (ليست على الإنترنت). إذا مسحتِ بيانات المتصفح ستضيع. سنضيف نسخة احتياطية قريبًا.') + '</div>';
  }
  function renderStore() {
    var el = $('store'); if (!el) return;
    var tot = 0; ITEMS.forEach(function (it) { tot += it.size || 0; });
    var line = nFiles(ITEMS.length) + ' · ' + esc(fmtSize(tot));
    el.innerHTML = line;
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then(function (e) {
        if (!e || !e.quota || !$('store')) return;
        var pc = Math.min(100, (e.usage || 0) / e.quota * 100);
        $('store').innerHTML = line + '<br>' + tt('Espace libre ≈ ', 'المساحة المتاحة ≈ ') + esc(fmtSize(Math.max(0, e.quota - (e.usage || 0)))) +
          '<div class="bar"><i style="width:' + Math.max(1, pc).toFixed(1) + '%"></i></div>';
      }).catch(function () { });
    }
  }

  function folderView() {
    var id = U.folder, back = '<button class="ib soft" data-act="back" aria-label="' + esc(tt('Retour', 'رجوع')) + '"><svg class="flip" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>';
    /* listes virtuelles : tous les PDF / images / fichiers */
    if (id.indexOf('k:') === 0) {
      var k = id.slice(2), lb = k === 'pdf' ? tt('Mes PDF', 'ملفات PDF') : k === 'img' ? tt('Mes Images', 'صوري') : tt('Mes fichiers', 'ملفاتي');
      var l = ITEMS.filter(function (it) { return it.kind === k; });
      return '<div class="hdr">' + back + '<span class="t">' + esc(lb) + ' <small>(' + l.length + ')</small></span><span class="ib"></span></div>' +
        (l.length ? rowsHtml(l, true) : '<div class="empty">' + tt('Rien pour l\'instant.', 'لا شيء حاليًا.') + '</div>');
    }
    var f = FMAP[id];
    if (!f) { U.folder = null; FSTACK = []; return homeView(); }
    var p = pathOf(id), title = p.length > 1 ? '<small>' + esc(p[p.length - 2].name) + ' › </small>' + esc(f.name) : esc(f.emoji + ' ' + f.name);
    var h = '<div class="hdr">' + back + '<span class="t">' + title + '</span>' +
      '<button class="ib soft" data-act="fsearch" aria-label="' + esc(tt('Rechercher', 'بحث')) + '">🔍</button>' +
      '<button class="ib soft" data-act="fmenu" data-id="' + id + '" aria-label="' + esc(tt('Options du dossier', 'خيارات المجلد')) + '" style="font-weight:700">⋮</button></div>';
    if (U.fsearch) {
      h += '<label class="search" style="margin-top:0"><span>🔍</span><input id="fq" type="search" autocomplete="off" value="' + esc(U.fq) + '" placeholder="' + esc(tt('Rechercher dans ', 'ابحثي في ') + f.name + '…') + '"></label>';
      if (U.fq.trim()) return h + '<div id="results">' + searchResults(U.fq, id) + '</div>';
    }
    var ch = f.sys === 'fav' ? [] : kids(id), its = itemsIn(id);
    if (!f.parent) {
      h += '<div class="fhero"><span class="lf" style="left:14px">🌿</span><span class="lf" style="right:14px;transform:scaleX(-1)">🌿</span>' + folderArt(f, 'big') +
        '<h2>' + esc(f.name) + '</h2><div class="ct">' + nFolders(ch.length) + ' • ' + nFiles(itemsDeep(id).length) + '</div></div>';
    }
    if (ch.length) h += '<div class="fgrid">' + ch.map(tile).join('') + '</div>';
    if (f.sys !== 'fav' && (!f.parent || ch.length)) h += '<button class="pillbtn" data-act="newFolder">＋ ' + tt('Ajouter un dossier', 'إضافة مجلد') + ' ✨</button>';
    if (its.length || (!ch.length && f.parent)) {
      var c = { all: its.length, pdf: 0, img: 0, file: 0 };
      its.forEach(function (it) { c[it.kind]++; });
      var shown = its.filter(function (it) { return U.kind === 'all' || it.kind === U.kind; });
      if (ch.length || !f.parent) h += '<div class="sec"><h2>' + tt('Fichiers', 'الملفات') + '</h2></div>';
      h += '<div class="chips">' + [['all', tt('Tous', 'الكل')], ['pdf', 'PDF'], ['img', tt('Images', 'صور')], ['file', tt('Autres', 'أخرى')]].filter(function (x) { return x[0] === 'all' || c[x[0]]; })
        .map(function (x) { return '<button class="chip' + (U.kind === x[0] ? ' on' : '') + '" data-act="kind" data-k="' + x[0] + '">' + esc(x[1]) + '<b>' + c[x[0]] + '</b></button>'; }).join('') + '</div>';
      if (shown.length) h += rowsHtml(shown, f.sys === 'fav');
      else h += '<div class="empty"><span class="big">' + esc(f.emoji || '📁') + '</span>' +
        (f.sys === 'fav' ? tt('Aucun favori dans cette matière.', 'لا توجد مفضلة في هذه المادة.') : tt('Ce dossier est vide.<br>Appuyez sur ＋ pour ajouter un fichier.', 'هذا المجلد فارغ.<br>اضغطي على ＋ لإضافة ملف.')) + '</div>';
    }
    return h;
  }

  /* ---------- aperçus ---------- */
  var BUSY = {};
  function loadThumbs(list) {
    list.forEach(function (it) {
      if (THUMBS[it.id] !== undefined || BUSY[it.id]) return;
      BUSY[it.id] = 1;
      getBlob('thumbs', it.id).then(function (b) {
        if (b) return b;
        if (it.kind === 'file') return null;
        return getBlob('blobs', it.id).then(function (fb) { return fb ? makeThumb(it.kind, fb) : null; }).then(function (nb) { if (nb) putThumb(it.id, nb).catch(function () { }); return nb; });
      }).then(function (b) {
        THUMBS[it.id] = b ? URL.createObjectURL(b) : ''; delete BUSY[it.id];
        if (b) document.querySelectorAll('[data-th="' + it.id + '"]').forEach(function (el) { el.innerHTML = '<img src="' + THUMBS[it.id] + '" alt="">'; });
      }).catch(function () { THUMBS[it.id] = ''; delete BUSY[it.id]; });
    });
  }
  function loadFolderImgs() {
    FOLDERS.forEach(function (f) {
      var key = 'f_' + f.id;
      if (!f.img || THUMBS[key] !== undefined || BUSY[key]) return;
      BUSY[key] = 1;
      getBlob('thumbs', key).then(function (b) {
        THUMBS[key] = b ? URL.createObjectURL(b) : ''; delete BUSY[key];
        if (b) document.querySelectorAll('[data-fimg="' + f.id + '"]').forEach(function (el) { el.innerHTML = '<img src="' + THUMBS[key] + '" alt="">'; });
      }).catch(function () { THUMBS[key] = ''; delete BUSY[key]; });
    });
  }
  function canvasToBlob(cv, q) { return new Promise(function (ok) { cv.toBlob(function (b) { ok(b); }, 'image/jpeg', q || 0.75); }); }
  function imgThumb(blob, W) {
    return new Promise(function (ok) {
      var url = URL.createObjectURL(blob), im = new Image();
      im.onload = function () {
        var r = Math.min(1, W / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(im.naturalWidth * r)); cv.height = Math.max(1, Math.round(im.naturalHeight * r));
        cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url); canvasToBlob(cv).then(ok);
      };
      im.onerror = function () { URL.revokeObjectURL(url); ok(null); };
      im.src = url;
    });
  }
  function makeThumb(kind, blob) {
    if (kind === 'img') return imgThumb(blob, 360);
    if (kind === 'pdf') {
      return pdfLib().then(function (lib) {
        return blob.arrayBuffer().then(function (buf) { return lib.getDocument({ data: buf, isEvalSupported: false }).promise; });
      }).then(function (doc) {
        return doc.getPage(1).then(function (pg) {
          var v0 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: 300 / v0.width });
          var cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
          var ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
          return pg.render({ canvasContext: ctx, viewport: vp }).promise.then(function () { doc.destroy(); return canvasToBlob(cv); });
        });
      }).catch(function () { return null; });
    }
    return Promise.resolve(null);
  }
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

  function refresh() {
    return Promise.all([getAll('items'), getAll('folders')]).then(function (r) {
      ITEMS = r[0]; FOLDERS = r[1]; idx();
      return ensureStructure();
    }).then(function () { idx(); render(); }).catch(function (e) {
      $('app').innerHTML = '<div class="empty"><span class="big">⚠️</span>' + tt('Impossible d\'ouvrir la bibliothèque sur ce navigateur.', 'تعذّر فتح المكتبة على هذا المتصفح.') + '<br><small>' + esc(e && e.message) + '</small></div>';
    });
  }

  /* ---------- fenêtres + bouton retour Android ---------- */
  var LAYERS = [];
  function pushLayer(closeFn) { LAYERS.push(closeFn); try { history.pushState({ bib: LAYERS.length }, ''); } catch (e) { } }
  function popLayer(fromHistory) { var fn = LAYERS.pop(); if (fn) fn(); if (!fromHistory) { SKIPPOP++; try { history.back(); } catch (e) { SKIPPOP--; } } }
  function sheet(html) {
    var open = !!$('ovl').innerHTML;
    $('ovl').innerHTML = '<div class="ov" data-act="ovbg"><div class="sh" role="dialog" aria-modal="true">' + html + '</div></div>';
    if (!open) pushLayer(function () { $('ovl').innerHTML = ''; });
  }
  function closeSheet() { if ($('ovl').innerHTML) popLayer(false); }

  var TOAST_T = null, UNDO = null;
  function toast(msg, undoFn) {
    clearTimeout(TOAST_T); UNDO = undoFn || null;
    $('toast').innerHTML = '<div class="toast" role="status"><span>' + esc(msg) + '</span>' + (undoFn ? '<button data-act="undo">' + tt('Annuler', 'تراجع') + '</button>' : '') + '</div>';
    TOAST_T = setTimeout(function () { $('toast').innerHTML = ''; UNDO = null; }, undoFn ? 8000 : 3000);
  }

  /* ---------- choisir un dossier (arbre) ---------- */
  var PICK = '';
  function treeHtml(exclude) {
    var out = [], ex = exclude ? subtree(exclude) : {};
    (function walk(pid, d) {
      kids(pid).forEach(function (f) {
        if (f.sys === 'fav') return;
        out.push('<button data-act="pick" data-id="' + f.id + '" class="' + (PICK === f.id ? 'on' : '') + '" style="padding-inline-start:' + (10 + d * 18) + 'px"' + (ex[f.id] ? ' disabled' : '') + '>' +
          '<span>' + esc(f.emoji || '📁') + '</span><span>' + esc(f.name) + '</span></button>');
        walk(f.id, d + 1);
      });
    })(null, 0);
    return '<div class="tree" id="tree">' + out.join('') + '</div>';
  }
  function defaultDest() {
    var f = U.folder && FMAP[U.folder];
    if (f) return f.sys === 'fav' ? (f.parent || '') : f.id;
    return FMAP[SET.last] ? SET.last : '';
  }

  /* ---------- bouton + : que voulez-vous ajouter ? ---------- */
  function fabSheet() {
    var inF = U.folder && FMAP[U.folder];
    sheet('<h2>' + tt('Ajouter', 'إضافة') + (inF ? ' · ' + esc(inF.name) : '') + '</h2><div class="opts">' +
      '<button class="opt" data-act="pickFiles"><span class="e">📄</span><span>' + tt('Fichier', 'ملف') + '<small>' + tt('PDF, image, document… (plusieurs à la fois)', 'PDF، صورة، مستند… (عدة ملفات معًا)') + '</small></span></button>' +
      '<button class="opt" data-act="newFolder"><span class="e">📁</span><span>' + (inF ? tt('Nouveau dossier', 'مجلد جديد') : tt('Nouvelle matière', 'مادة جديدة')) + '</span></button>' +
      '<button class="opt dis" data-act="soon"><span class="e">🗒️</span><span>' + tt('Note écrite', 'ملاحظة كتابية') + '<small>' + tt('Bientôt', 'قريبًا') + '</small></span></button>' +
      '<button class="opt dis" data-act="soon"><span class="e">🔗</span><span>' + tt('Lien', 'رابط') + '<small>' + tt('Bientôt', 'قريبًا') + '</small></span></button>' +
      '<button class="opt dis" data-act="soon"><span class="e">🎙️</span><span>' + tt('Note vocale', 'ملاحظة صوتية') + '<small>' + tt('Bientôt', 'قريبًا') + '</small></span></button>' +
      '</div>');
  }

  /* ---------- ajout de fichiers ---------- */
  var PENDING = [];
  function addSheet(files) {
    PENDING = files; PICK = defaultDest();
    var tot = 0; files.forEach(function (f) { tot += f.size; });
    var big = files.some(function (f) { return f.size > 50 * 1048576 || /^video\//.test(f.type); });
    sheet('<h2>' + tt('Ajouter ' + nFiles(files.length), 'إضافة ' + nFiles(files.length)) + ' · ' + esc(fmtSize(tot)) + '</h2>' +
      '<ul class="list-f">' + files.map(function (f) { return '<li>' + kindEmoji(kindOf(f)) + ' ' + esc(f.name) + ' <small>(' + esc(fmtSize(f.size)) + ')</small></li>'; }).join('') + '</ul>' +
      (big ? '<div class="warn">⚠️ ' + tt('Fichier volumineux : il prendra beaucoup de place dans le téléphone. Pour les vidéos, il vaut mieux garder un lien (YouTube, Drive).', 'ملف كبير: سيأخذ مساحة كبيرة في الهاتف. للفيديوهات، الأفضل حفظ رابط (يوتيوب، درايف).') + '</div>' : '') +
      (files.length === 1 ? '<label for="fTitle">' + tt('Titre', 'العنوان') + '</label><input type="text" id="fTitle" value="' + esc(baseName(files[0].name)) + '">' : '') +
      '<label>' + tt('Ranger dans le dossier :', 'ضعيه في المجلد:') + '</label>' + treeHtml() +
      '<div class="btns"><button class="b sec" data-act="close">' + tt('Annuler', 'إلغاء') + '</button><button class="b pr" data-act="doAdd">' + tt('Enregistrer', 'حفظ') + '</button></div>');
    var on = document.querySelector('#tree .on'); if (on) on.scrollIntoView({ block: 'center' });
  }
  function doAdd() {
    if (!PICK || !FMAP[PICK]) { toast(tt('Choisissez un dossier', 'اختاري مجلدًا')); return; }
    var files = PENDING, dest = PICK; PENDING = [];
    var title1 = $('fTitle') ? ($('fTitle').value || '').trim().slice(0, 120) : '';
    SET.last = dest; saveSet();
    closeSheet();
    if (!files.length) return;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () { });
    var done = 0, fail = 0, now = Date.now(), chain = Promise.resolve();
    toast(tt('Enregistrement…', 'جارٍ الحفظ…'));
    files.forEach(function (f, i) {
      chain = chain.then(function () {
        var k = kindOf(f);
        var it = { id: uid(), kind: k, title: (files.length === 1 && title1) ? title1 : (baseName(f.name) || tt('Sans titre', 'بدون عنوان')), name: f.name || '', type: f.type || '', size: f.size || 0, folder: dest, fav: false, subj: '', at: now + i };
        return putItem(it, f, null).then(function () {
          done++; ITEMS.push(it);
          return makeThumb(k, f).then(function (th) { if (th) return putThumb(it.id, th); }).catch(function () { });
        }).catch(function () { fail++; });
      });
    });
    chain.then(refresh).then(function () {
      if (fail) toast(tt(fail + ' fichier(s) non enregistré(s) : espace insuffisant ?', 'تعذّر حفظ ' + fail + ' ملف: ربما المساحة غير كافية؟'));
      else toast(tt(done > 1 ? done + ' fichiers enregistrés ✓' : 'Fichier enregistré ✓', done > 1 ? 'تم حفظ ' + done + ' ملفات ✓' : 'تم حفظ الملف ✓'));
    });
  }

  /* ---------- dossiers : créer, personnaliser, supprimer ---------- */
  var FEDIT = null;   // {id|null, parent, name, emoji, color, img, newImg:Blob|null, delImg}
  function folderSheet(id, parent) {
    var f = id ? FMAP[id] : null;
    if (!FEDIT) FEDIT = f ? { id: f.id, parent: f.parent, name: f.name, emoji: f.emoji, color: f.color, img: f.img, newImg: null, delImg: false }
      : { id: null, parent: parent || null, name: '', emoji: parent ? '📁' : '📚', color: parent ? 'bleu' : 'rose', img: 0, newImg: null, delImg: false };
    var e = FEDIT, isSubj = !e.parent;
    var prevF = { id: e.id || 'new', color: e.color, emoji: e.emoji, img: 0 };
    var pv = folderArt(prevF, 'big');
    if (e.newImg) pv = pv.replace(/(<div class="fr"[^>]*>)[^<]*(<\/div>)/, '$1<img src="' + e.newImgUrl + '" alt="">$2');
    else if (e.img && !e.delImg && THUMBS['f_' + e.id]) pv = pv.replace(/(<div class="fr"[^>]*>)[^<]*(<\/div>)/, '$1<img src="' + THUMBS['f_' + e.id] + '" alt="">$2');
    var hasImg = !!e.newImg || (e.img && !e.delImg);
    sheet('<h2>' + (f ? tt('Personnaliser le dossier', 'تخصيص المجلد') : isSubj ? tt('Nouvelle matière', 'مادة جديدة') : tt('Nouveau dossier', 'مجلد جديد')) + '</h2>' +
      '<div class="prev">' + pv + '</div>' +
      '<label for="feName">' + tt('Nom', 'الاسم') + '</label><input type="text" id="feName" maxlength="60" value="' + esc(e.name) + '" placeholder="' + esc(isSubj ? tt('ex. Rhumatologie', 'مثال: Rhumatologie') : tt('ex. Fiches ECG', 'مثال: Fiches ECG')) + '">' +
      (!f && isSubj ? '<p style="font-size:12px;color:var(--muted)">' + tt('Les 9 dossiers (Images, Résumés, Cours officiels…) seront créés automatiquement.', 'سيتم إنشاء المجلدات التسعة (Images، Résumés، Cours officiels…) تلقائيًا.') + '</p>' : '') +
      '<label>' + tt('Couleur', 'اللون') + '</label><div class="colors">' + Object.keys(COLORS).map(function (k) {
        return '<button data-act="feColor" data-c="' + k + '" class="' + (e.color === k ? 'on' : '') + '" style="background:linear-gradient(160deg,' + COLORS[k][0] + ',' + COLORS[k][1] + ')" aria-label="' + k + '"></button>';
      }).join('') + '</div>' +
      '<label>' + tt('Icône', 'الأيقونة') + '</label><div class="emojis">' + EMOJIS.map(function (x) { return '<button data-act="feEmoji" data-e="' + x + '" class="' + (e.emoji === x && !hasImg ? 'on' : '') + '">' + x + '</button>'; }).join('') + '</div>' +
      '<div class="btns" style="margin-top:10px"><button class="b sec" data-act="feImg">🖼️ ' + tt('Mettre une image', 'وضع صورة') + '</button>' +
      (hasImg ? '<button class="b sec" data-act="feNoImg">' + tt('Retirer l\'image', 'إزالة الصورة') + '</button>' : '') + '</div>' +
      '<div class="btns"><button class="b sec" data-act="feCancel">' + tt('Annuler', 'إلغاء') + '</button><button class="b pr" data-act="feSave">' + tt('Enregistrer', 'حفظ') + '</button></div>');
  }
  function feKeepName() { var el = $('feName'); if (el && FEDIT) FEDIT.name = el.value; }
  function feSave() {
    feKeepName();
    var e = FEDIT, name = (e.name || '').trim().slice(0, 60);
    if (!name) { toast(tt('Écrivez un nom', 'اكتبي اسمًا')); return; }
    var recs, f;
    if (e.id) {
      var o = FMAP[e.id]; f = {}; for (var k in o) f[k] = o[k];
      f.name = name; f.emoji = e.emoji; f.color = e.color;
      recs = [f];
    } else if (!e.parent) {
      recs = mkSubject(name, e.emoji, e.color, subjectsList().length); f = recs[0];
    } else {
      f = { id: uid(), parent: e.parent, name: name, emoji: e.emoji, color: e.color, img: 0, sys: '', order: kids(e.parent).length + 10, at: Date.now() };
      recs = [f];
    }
    var key = 'f_' + f.id, p = Promise.resolve();
    if (e.newImg) { f.img = 1; p = putThumb(key, e.newImg); }
    else if (e.delImg) { f.img = 0; p = delThumb(key); }
    if (THUMBS[key] && (e.newImg || e.delImg)) { try { URL.revokeObjectURL(THUMBS[key]); } catch (x) { } }
    if (e.newImg || e.delImg) delete THUMBS[key];
    var isNew = !e.id;
    p.then(function () { return putRecs('folders', recs); }).then(function () {
      FEDIT = null; closeSheet(); return refresh();
    }).then(function () { toast(isNew ? tt('Dossier créé ✓', 'تم إنشاء المجلد ✓') : tt('Modifié ✓', 'تم التعديل ✓')); })
      .catch(function () { toast(tt('Erreur d\'enregistrement', 'خطأ في الحفظ')); });
  }
  function fmenuSheet(id) {
    var f = FMAP[id]; if (!f) return;
    var n = itemsDeep(id).length, nf = Object.keys(subtree(id)).length - 1;
    sheet('<h2>' + esc(f.emoji + ' ' + f.name) + '</h2><p style="font-size:12px;color:var(--muted)">' + nFolders(nf) + ' • ' + nFiles(n) + '</p><div class="opts">' +
      '<button class="opt" data-act="fEdit" data-id="' + id + '"><span class="e">🎨</span><span>' + tt('Renommer, couleur, icône, image', 'إعادة التسمية، اللون، الأيقونة، الصورة') + '</span></button>' +
      (f.sys !== 'fav' ? '<button class="opt" data-act="newFolder"><span class="e">📁</span><span>' + tt('Nouveau sous-dossier', 'مجلد فرعي جديد') + '</span></button>' : '') +
      (f.parent ? '<button class="opt" data-act="fMove" data-id="' + id + '"><span class="e">↪️</span><span>' + tt('Déplacer le dossier', 'نقل المجلد') + '</span></button>' : '') +
      '<button class="opt" data-act="fAskDel" data-id="' + id + '" style="color:#B3261E"><span class="e">🗑️</span><span>' + tt('Supprimer le dossier', 'حذف المجلد') + '</span></button></div>');
  }
  function fAskDel(id) {
    var f = FMAP[id]; if (!f) return;
    var n = f.sys === 'fav' ? 0 : itemsDeep(id).length, nf = Object.keys(subtree(id)).length - 1;
    sheet('<h2>' + tt('Supprimer « ', 'حذف « ') + esc(f.name) + ' » ?</h2>' +
      (f.sys === 'fav' ? '<p>' + tt('Seul ce raccourci est supprimé : vos fichiers favoris restent.', 'يُحذف هذا الاختصار فقط: ملفاتك المفضلة تبقى.') + '</p>' :
        '<p>' + tt('Tout son contenu sera supprimé : ', 'سيُحذف كل ما بداخله: ') + '<b>' + nFolders(nf) + ' • ' + nFiles(n) + '</b></p>') +
      '<p style="font-size:12.5px;color:var(--muted)">' + tt('Vous pourrez annuler pendant quelques secondes juste après.', 'يمكنك التراجع خلال ثوانٍ بعد الحذف.') + '</p>' +
      '<div class="btns"><button class="b sec" data-act="close">' + tt('Garder', 'إبقاء') + '</button><button class="b dng" data-act="fDoDel" data-id="' + id + '">' + tt('Supprimer', 'حذف') + '</button></div>');
  }
  function fDoDel(id) {
    var f = FMAP[id]; if (!f) return;
    closeSheet();
    var st = subtree(id), fs = FOLDERS.filter(function (x) { return st[x.id]; });
    var its = f.sys === 'fav' ? [] : ITEMS.filter(function (it) { return st[it.folder]; });
    /* copie en mémoire pour « Annuler » */
    var keep = { fs: fs, its: its, blobs: {}, thumbs: {} };
    var reads = [];
    its.forEach(function (it) {
      reads.push(getBlob('blobs', it.id).then(function (b) { keep.blobs[it.id] = b; }));
      reads.push(getBlob('thumbs', it.id).then(function (b) { keep.thumbs[it.id] = b; }));
    });
    fs.forEach(function (x) { if (x.img) reads.push(getBlob('thumbs', 'f_' + x.id).then(function (b) { keep.thumbs['f_' + x.id] = b; })); });
    Promise.all(reads).then(function () {
      return tx(['items', 'blobs', 'thumbs', 'folders'], 'readwrite', function (t) {
        its.forEach(function (it) { t.objectStore('items').delete(it.id); t.objectStore('blobs').delete(it.id); t.objectStore('thumbs').delete(it.id); });
        fs.forEach(function (x) { t.objectStore('folders').delete(x.id); t.objectStore('thumbs').delete('f_' + x.id); });
      });
    }).then(function () {
      if (U.folder && st[U.folder]) { var nb = 0; while (U.folder && st[U.folder] && FSTACK.length) { U.folder = FSTACK.pop(); nb++; } if (nb) { SKIPPOP++; try { history.go(-nb); } catch (e) { SKIPPOP--; } } if (U.folder && st[U.folder]) U.folder = null; }
      return refresh();
    }).then(function () {
      toast(tt('Dossier supprimé', 'تم حذف المجلد'), function () {
        tx(['items', 'blobs', 'thumbs', 'folders'], 'readwrite', function (t) {
          keep.fs.forEach(function (x) { t.objectStore('folders').put(x); });
          keep.its.forEach(function (it) { t.objectStore('items').put(it); if (keep.blobs[it.id]) t.objectStore('blobs').put(keep.blobs[it.id], it.id); });
          Object.keys(keep.thumbs).forEach(function (k) { if (keep.thumbs[k]) t.objectStore('thumbs').put(keep.thumbs[k], k); });
        }).then(refresh).then(function () { toast(tt('Restauré ✓', 'تمت الاستعادة ✓')); });
      });
    }).catch(function () { toast(tt('Erreur de suppression', 'خطأ في الحذف')); });
  }

  /* déplacer un fichier ou un dossier */
  var MOVE = null; // {type:'item'|'folder', id}
  function moveSheet(type, id) {
    MOVE = { type: type, id: id };
    var cur = type === 'item' ? (find(id) || {}).folder : (FMAP[id] || {}).parent;
    PICK = cur || '';
    sheet('<h2>' + tt('Déplacer vers…', 'نقل إلى…') + '</h2>' + treeHtml(type === 'folder' ? id : null) +
      '<div class="btns"><button class="b sec" data-act="close">' + tt('Annuler', 'إلغاء') + '</button><button class="b pr" data-act="doMove">' + tt('Déplacer', 'نقل') + '</button></div>');
  }
  function doMove() {
    var m = MOVE; if (!m || !PICK || !FMAP[PICK]) return;
    var p;
    if (m.type === 'item') { var it = find(m.id); if (!it) return; var n = {}; for (var k in it) n[k] = it[k]; n.folder = PICK; p = putRecs('items', [n]); }
    else { var f = FMAP[m.id]; if (!f || subtree(m.id)[PICK]) return; var g = {}; for (var k2 in f) g[k2] = f[k2]; g.parent = PICK; p = putRecs('folders', [g]); }
    closeSheet();
    p.then(refresh).then(function () { toast(tt('Déplacé ✓', 'تم النقل ✓')); }).catch(function () { toast(tt('Erreur', 'خطأ')); });
  }

  /* ---------- menu d'un fichier ---------- */
  function menuSheet(id) {
    var it = find(id); if (!it) return;
    var p = pathOf(it.folder).map(function (x) { return x.name; }).join(' › ');
    sheet('<h2>' + kindEmoji(it.kind) + ' ' + esc(it.title) + '</h2>' +
      '<p style="font-size:12px;color:var(--muted)">' + esc(p) + '<br>' + esc(it.name) + ' · ' + esc(fmtSize(it.size)) + ' · ' + esc(fmtDate(it.at)) + '</p><div class="opts">' +
      '<button class="opt" data-act="favT" data-id="' + id + '"><span class="e">' + (it.fav ? '☆' : '⭐') + '</span><span>' + (it.fav ? tt('Retirer des favoris', 'إزالة من المفضلة') : tt('Ajouter aux favoris', 'إضافة إلى المفضلة')) + '</span></button>' +
      '<button class="opt" data-act="rename" data-id="' + id + '"><span class="e">✏️</span><span>' + tt('Renommer', 'إعادة التسمية') + '</span></button>' +
      '<button class="opt" data-act="iMove" data-id="' + id + '"><span class="e">↪️</span><span>' + tt('Déplacer', 'نقل') + '</span></button>' +
      '<button class="opt" data-act="share" data-id="' + id + '"><span class="e">↗️</span><span>' + tt('Partager / Ouvrir avec…', 'مشاركة / فتح بـ…') + '</span></button>' +
      '<button class="opt" data-act="download" data-id="' + id + '"><span class="e">⬇️</span><span>' + tt('Télécharger', 'تنزيل') + '</span></button>' +
      '<button class="opt" data-act="askDel" data-id="' + id + '" style="color:#B3261E"><span class="e">🗑️</span><span>' + tt('Supprimer', 'حذف') + '</span></button></div>');
  }
  function renameSheet(id) {
    var it = find(id); if (!it) return;
    sheet('<h2>' + tt('Renommer', 'إعادة التسمية') + '</h2><input type="text" id="eTitle" maxlength="120" value="' + esc(it.title) + '">' +
      '<div class="btns"><button class="b sec" data-act="close">' + tt('Annuler', 'إلغاء') + '</button><button class="b pr" data-act="saveRename" data-id="' + id + '">' + tt('Enregistrer', 'حفظ') + '</button></div>');
  }
  function updItem(id, fn, msg) {
    var it = find(id); if (!it) return;
    var n = {}; for (var k in it) n[k] = it[k];
    fn(n);
    putRecs('items', [n]).then(refresh).then(function () { if (msg) toast(msg); }).catch(function () { toast(tt('Erreur d\'enregistrement', 'خطأ في الحفظ')); });
  }
  function askDel(id) {
    var it = find(id); if (!it) return;
    sheet('<h2>' + tt('Supprimer ce fichier ?', 'حذف هذا الملف؟') + '</h2><p><b>' + esc(it.title) + '</b> (' + esc(fmtSize(it.size)) + ')</p>' +
      '<p style="font-size:12.5px;color:var(--muted)">' + tt('Vous pourrez annuler pendant quelques secondes juste après.', 'يمكنك التراجع خلال ثوانٍ بعد الحذف.') + '</p>' +
      '<div class="btns"><button class="b sec" data-act="close">' + tt('Garder', 'إبقاء') + '</button><button class="b dng" data-act="doDel" data-id="' + id + '">' + tt('Supprimer', 'حذف') + '</button></div>');
  }
  function doDel(id) {
    var it = find(id); if (!it) return;
    closeSheet();
    if (VIEW && VIEW.it.id === id) { SKIPPOP++; LAYERS.pop(); closeViewer(); try { history.back(); } catch (e) { SKIPPOP--; } }
    Promise.all([getBlob('blobs', id), getBlob('thumbs', id)]).then(function (r) {
      var keep = { it: it, blob: r[0], thumb: r[1] };
      return tx(['items', 'blobs', 'thumbs'], 'readwrite', function (t) { t.objectStore('items').delete(id); t.objectStore('blobs').delete(id); t.objectStore('thumbs').delete(id); }).then(function () {
        if (THUMBS[id]) { try { URL.revokeObjectURL(THUMBS[id]); } catch (e) { } }
        delete THUMBS[id];
        return refresh();
      }).then(function () {
        toast(tt('Supprimé', 'تم الحذف'), function () { putItem(keep.it, keep.blob, keep.thumb).then(refresh).then(function () { toast(tt('Restauré ✓', 'تمت الاستعادة ✓')); }); });
      });
    }).catch(function () { toast(tt('Erreur de suppression', 'خطأ في الحذف')); });
  }
  function fileFor(it) {
    return getBlob('blobs', it.id).then(function (b) {
      if (!b) throw new Error('missing');
      var nm = it.name || (it.title + (it.kind === 'pdf' ? '.pdf' : ''));
      try { return new File([b], nm, { type: it.type || b.type || 'application/octet-stream' }); } catch (e) { return b; }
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
      if (navigator.canShare && navigator.share && navigator.canShare({ files: [f] })) return navigator.share({ files: [f], title: it.title }).catch(function () { });
      download(it);
    }).catch(function () { toast(tt('Fichier introuvable', 'الملف غير موجود')); });
  }

  /* ---------- visionneuse (comme la maquette : barre en haut, pages + zoom en bas) ----------
     it.op = date de la dernière ouverture (pour « Ouverts récemment »), it.pg = dernière page lue d'un PDF. */
  var VIEW = null;
  function markOpened(it, extra) {
    var n = {}; for (var k in it) n[k] = it[k];
    n.op = Date.now(); if (extra) for (var k2 in extra) n[k2] = extra[k2];
    for (var k3 in n) it[k3] = n[k3];
    putRecs('items', [n]).catch(function () { });
  }
  function openViewer(id) {
    var it = find(id); if (!it) return;
    markOpened(it);
    if (it.kind === 'file') { menuSheet(id); return; }
    VIEW = { it: it, url: null, doc: null, zoom: 1, obs: null, rendered: {}, cur: 1, n: 1 };
    var ar = SET.lang === 'ar';
    $('viewer').innerHTML = '<div class="vw"><div class="bar">' +
      '<button class="ib" data-act="vclose" aria-label="' + esc(tt('Retour', 'رجوع')) + '"><svg class="flip" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>' +
      '<div class="t" id="vtitle">' + esc(it.title) + '</div>' +
      '<button class="ib" data-act="download" data-id="' + it.id + '" aria-label="' + esc(tt('Télécharger', 'تنزيل')) + '">⬇</button>' +
      '<button class="ib" data-act="menu" data-id="' + it.id + '" aria-label="' + esc(tt('Options', 'خيارات')) + '">⋮</button>' +
      '</div><div class="body' + (it.kind === 'img' ? ' imgv' : '') + '" id="vbody"><div class="msg">' + tt('Chargement…', 'جارٍ التحميل…') + '</div></div>' +
      '<div class="foot"><div class="pgnav"><button data-act="pgGo" data-d="-1" aria-label="' + esc(tt('Page précédente', 'الصفحة السابقة')) + '"><svg class="flip" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>' +
      '<span id="pgind">1 / 1</span><button data-act="pgGo" data-d="1" aria-label="' + esc(tt('Page suivante', 'الصفحة التالية')) + '"><svg class="flip" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button></div>' +
      '<span style="flex:1"></span>' +
      '<button class="zb" data-act="zoom" data-z="-1" aria-label="' + esc(tt('Réduire', 'تصغير')) + '">🔍<b>−</b></button>' +
      '<button class="zb" data-act="zoom" data-z="1" aria-label="' + esc(tt('Agrandir', 'تكبير')) + '">🔍<b>+</b></button></div></div>';
    pushLayer(closeViewer);
    getBlob('blobs', id).then(function (b) {
      if (!VIEW || VIEW.it !== it) return;
      if (!b) throw new Error('missing');
      if (it.kind === 'img') { VIEW.url = URL.createObjectURL(b); $('vbody').innerHTML = '<img src="' + VIEW.url + '" alt="' + esc(it.title) + '">'; return; }
      return pdfLib().then(function (lib) {
        return b.arrayBuffer().then(function (buf) { return lib.getDocument({ data: buf, isEvalSupported: false }).promise; });
      }).then(function (doc) {
        if (!VIEW || VIEW.it !== it) { doc.destroy(); return; }
        VIEW.doc = doc; VIEW.n = doc.numPages;
        var start = it.pg > 1 && it.pg <= doc.numPages ? it.pg : 1;
        layoutPdf(start);
        if (start > 1) toast(tt('Reprise à la page ' + start, 'متابعة من الصفحة ' + start));
      });
    }).catch(function () {
      if (!VIEW || VIEW.it !== it) return;
      $('vbody').innerHTML = '<div class="msg">' + tt('Impossible d\'afficher ce fichier ici.', 'تعذّر عرض هذا الملف هنا.') +
        '<br><button class="b pr" data-act="share" data-id="' + it.id + '">' + tt('Ouvrir avec une autre application', 'فتحه بتطبيق آخر') + '</button></div>';
    });
  }
  function closeViewer() {
    var v = VIEW; if (!v) return;
    var fresh = find(v.it.id);
    if (v.doc && fresh && v.cur !== (fresh.pg || 1)) markOpened(fresh, { pg: v.cur });
    if (v.obs) v.obs.disconnect();
    if (v.doc) { try { v.doc.destroy(); } catch (e) { } }
    if (v.url) URL.revokeObjectURL(v.url);
    VIEW = null; $('viewer').innerHTML = '';
    render();
  }
  function layoutPdf(goTo) {
    var v = VIEW, doc = v.doc, body = $('vbody');
    var avail = Math.max(200, body.clientWidth - 20) * v.zoom;
    v.rendered = {};
    if (v.obs) v.obs.disconnect();
    doc.getPage(1).then(function (p1) {
      if (VIEW !== v) return;
      var vp1 = p1.getViewport({ scale: 1 }), ratio = vp1.height / vp1.width, h = '';
      for (var i = 1; i <= doc.numPages; i++) h += '<div class="pg" data-p="' + i + '" style="width:' + Math.round(avail) + 'px;height:' + Math.round(avail * ratio) + 'px"><span class="n">' + i + '</span></div>';
      body.innerHTML = '<div class="pages" style="' + (v.zoom > 1 ? 'align-items:flex-start;padding-inline:10px;width:max-content;min-width:100%' : '') + '">' + h + '</div>';
      v.obs = new IntersectionObserver(function (ents) {
        ents.forEach(function (en) { if (en.isIntersecting) drawPage(v, +en.target.getAttribute('data-p'), en.target, avail); });
      }, { root: body, rootMargin: '600px 0px' });
      body.querySelectorAll('.pg').forEach(function (el) { v.obs.observe(el); });
      body.onscroll = function () { updatePgInd(v); };
      if (goTo > 1) goPage(goTo); else updatePgInd(v);
    });
  }
  function drawPage(v, n, el, avail) {
    if (v.rendered[n] || VIEW !== v) return;
    v.rendered[n] = 1;
    v.doc.getPage(n).then(function (pg) {
      if (VIEW !== v) return;
      var vp0 = pg.getViewport({ scale: 1 }), dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      var vp = pg.getViewport({ scale: avail / vp0.width * dpr });
      el.style.height = Math.round(avail * vp0.height / vp0.width) + 'px';
      var cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      return pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise.then(function () { if (VIEW === v) el.insertBefore(cv, el.firstChild); });
    }).catch(function () { v.rendered[n] = 0; });
  }
  function updatePgInd(v) {
    var ind = $('pgind'), body = $('vbody'); if (!ind || !body || VIEW !== v || !v.doc) return;
    var mid = body.scrollTop + body.clientHeight / 2, cur = 1;
    body.querySelectorAll('.pg').forEach(function (el) { if (el.offsetTop <= mid) cur = +el.getAttribute('data-p'); });
    v.cur = cur; ind.textContent = cur + ' / ' + v.n;
  }
  function goPage(n) {
    var v = VIEW, body = $('vbody'); if (!v || !v.doc || !body) return;
    n = Math.max(1, Math.min(v.n, n));
    var el = body.querySelector('.pg[data-p="' + n + '"]'); if (!el) return;
    body.scrollTop = el.offsetTop - 10;
    v.cur = n; $('pgind').textContent = n + ' / ' + v.n;
  }
  function zoomView(dir) {
    var v = VIEW; if (!v) return;
    var steps = [1, 1.5, 2, 3], i = Math.max(0, Math.min(steps.length - 1, steps.indexOf(v.zoom) + dir));
    if (steps[i] === v.zoom) return;
    var body = $('vbody');
    if (v.it.kind === 'img') {
      var im = body.querySelector('img'); if (!im) return;
      var fx = body.scrollWidth ? (body.scrollLeft + body.clientWidth / 2) / body.scrollWidth : .5, fy = body.scrollHeight ? (body.scrollTop + body.clientHeight / 2) / body.scrollHeight : .5;
      v.zoom = steps[i];
      body.classList.toggle('zoom', v.zoom > 1);
      im.style.width = v.zoom > 1 ? (v.zoom * 100) + '%' : '';
      body.scrollLeft = fx * body.scrollWidth - body.clientWidth / 2; body.scrollTop = fy * body.scrollHeight - body.clientHeight / 2;
      return;
    }
    if (!v.doc) return;
    var page = v.cur;
    v.zoom = steps[i]; layoutPdf(page);
  }

  /* ---------- clics (un seul gestionnaire) ---------- */
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act]'); if (!el) return;
    var a = el.getAttribute('data-act'), id = el.getAttribute('data-id');
    if (a === 'ovbg') { if (ev.target === el) { FEDIT = null; closeSheet(); } return; }
    if (a === 'tab') { var t = el.getAttribute('data-t'); if (U.tab === t && !U.folder) { window.scrollTo(0, 0); return; } goTab(t); }
    else if (a === 'openF') { U.q = ''; openFolder(id); }
    else if (a === 'back') { if (FSTACK.length) history.back(); else { U.folder = null; render(); } }
    else if (a === 'fab') fabSheet();
    else if (a === 'pickFiles') { closeSheet(); $('fileIn').value = ''; $('fileIn').click(); }
    else if (a === 'soon') toast(tt('Bientôt disponible 🌸', 'قريبًا 🌸'));
    else if (a === 'pick') { PICK = id; document.querySelectorAll('#tree button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-id') === id); }); }
    else if (a === 'doAdd') doAdd();
    else if (a === 'close') closeSheet();
    else if (a === 'kind') { U.kind = el.getAttribute('data-k'); render(); }
    else if (a === 'fsearch') { U.fsearch = !U.fsearch; U.fq = ''; render(); if (U.fsearch && $('fq')) $('fq').focus(); }
    else if (a === 'newFolder') {
      var cur = U.folder && FMAP[U.folder], par = cur ? (cur.sys === 'fav' ? cur.parent : cur.id) : null;
      FEDIT = null; folderSheet(null, par);
    }
    else if (a === 'fmenu') fmenuSheet(id);
    else if (a === 'fEdit') { FEDIT = null; folderSheet(id); }
    else if (a === 'feColor') { feKeepName(); FEDIT.color = el.getAttribute('data-c'); folderSheet(FEDIT.id, FEDIT.parent); }
    else if (a === 'feEmoji') { feKeepName(); FEDIT.emoji = el.getAttribute('data-e'); if (FEDIT.newImg || FEDIT.img) { FEDIT.newImg = null; FEDIT.delImg = !!FEDIT.img; } folderSheet(FEDIT.id, FEDIT.parent); }
    else if (a === 'feImg') { feKeepName(); $('imgIn').value = ''; $('imgIn').click(); }
    else if (a === 'feNoImg') { feKeepName(); FEDIT.newImg = null; FEDIT.delImg = !!FEDIT.img; folderSheet(FEDIT.id, FEDIT.parent); }
    else if (a === 'feCancel') { FEDIT = null; closeSheet(); }
    else if (a === 'feSave') feSave();
    else if (a === 'fMove') moveSheet('folder', id);
    else if (a === 'fAskDel') fAskDel(id);
    else if (a === 'fDoDel') fDoDel(id);
    else if (a === 'open') openViewer(id);
    else if (a === 'menu') menuSheet(id);
    else if (a === 'favT') { var it0 = find(id); closeSheet(); updItem(id, function (n) { n.fav = !n.fav; }, it0 && !it0.fav ? tt('Ajouté aux favoris ⭐', 'أضيف إلى المفضلة ⭐') : tt('Retiré des favoris', 'أزيل من المفضلة')); }
    else if (a === 'rename') renameSheet(id);
    else if (a === 'saveRename') { var v = ($('eTitle').value || '').trim().slice(0, 120); closeSheet(); if (v) { updItem(id, function (n) { n.title = v; }, tt('Modifié ✓', 'تم التعديل ✓')); if (VIEW && VIEW.it.id === id) { VIEW.it.title = v; $('vtitle').textContent = v; } } }
    else if (a === 'iMove') moveSheet('item', id);
    else if (a === 'doMove') doMove();
    else if (a === 'askDel') askDel(id);
    else if (a === 'doDel') doDel(id);
    else if (a === 'undo') { var f = UNDO; UNDO = null; $('toast').innerHTML = ''; if (f) f(); }
    else if (a === 'share') { var it = find(id); if (it) share(it); }
    else if (a === 'download') { var it2 = find(id); if (it2) download(it2); }
    else if (a === 'vclose') { if (VIEW) popLayer(false); }
    else if (a === 'zoom') zoomView(+el.getAttribute('data-z'));
    else if (a === 'pgGo') { if (VIEW && VIEW.doc) goPage(VIEW.cur + (+el.getAttribute('data-d'))); }
    else if (a === 'rec') { U.rec = el.getAttribute('data-r'); render(); }
    else if (a === 'setLang') { SET.lang = el.getAttribute('data-l'); saveSet(); applyLang(); render(); }
  });
  $('fileIn').addEventListener('change', function () { var fs = Array.prototype.slice.call(this.files || []); if (fs.length) addSheet(fs); });
  $('imgIn').addEventListener('change', function () {
    var f = this.files && this.files[0]; if (!f || !FEDIT) return;
    imgThumb(f, 320).then(function (b) {
      if (!b || !FEDIT) { toast(tt('Image illisible', 'تعذّرت قراءة الصورة')); return; }
      if (FEDIT.newImgUrl) { try { URL.revokeObjectURL(FEDIT.newImgUrl); } catch (e) { } }
      FEDIT.newImg = b; FEDIT.newImgUrl = URL.createObjectURL(b); FEDIT.delImg = false;
      folderSheet(FEDIT.id, FEDIT.parent);
    });
  });
  /* champs de recherche et prénom (affichage mis à jour sans perdre le clavier) */
  document.addEventListener('input', function (ev) {
    var t = ev.target;
    if (t.id === 'q') { U.q = t.value; var r = $('results'); if (U.q.trim() && r) r.innerHTML = searchResults(U.q, null); else { render(); var q = $('q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } } }
    else if (t.id === 'fq') { U.fq = t.value; render(); var fq = $('fq'); if (fq) { fq.focus(); fq.setSelectionRange(fq.value.length, fq.value.length); } }
    else if (t.id === 'pName') { SET.name = t.value.slice(0, 40); saveSet(); }
  });

  applyLang();
  refresh();
})();
