/* Ma Bibliothèque : bibliothèque médicale personnelle (matières → dossiers → fichiers), gardée dans le téléphone (IndexedDB).
   Application indépendante : ses propres données, son propre dépôt.
   Stockage : base IndexedDB « bib_v1 » (version 2) :
     items   = fiche de chaque élément {id, kind:'pdf'|'img'|'audio'|'file'|'note'|'link', dur/pos/memo (audio), title, name, type, size, folder, fav, subj, at, op (dernière ouverture), pg (dernière page lue)}
     folders = dossiers {id, parent (null = matière), name, emoji, color, img (0/1), sys ('' ou 'images','resumes','cours','audios','examens','liens','videos','notes','fav'), order, at}
     blobs   = le fichier lui-même (clé = id de l'item)
     thumbs  = petites images d'aperçu (clé = id de l'item, ou 'f_'+id du dossier pour l'image d'un dossier)
   Réglages : localStorage « bib_set » {lang, name, seeded, last, lastBackup}.
   Anciennes données (version 1, sans dossiers) : chaque fichier est rangé automatiquement dans la matière écrite dans « subj ». */
(function () {
  'use strict';

  /* ---------- réglages et traduction ---------- */
  var SET = { lang: 'fr', name: '', seeded: 0, last: '', lastBackup: 0, sort: 'new' };
  try {
    var s0 = JSON.parse(localStorage.getItem('bib_set') || '{}') || {};
    if (s0.lang === 'fr' || s0.lang === 'ar') SET.lang = s0.lang;
    if (typeof s0.name === 'string') SET.name = s0.name.slice(0, 40);
    if (s0.seeded) SET.seeded = 1;
    if (typeof s0.last === 'string') SET.last = s0.last;
    if (typeof s0.lastBackup === 'number') SET.lastBackup = s0.lastBackup;
    if (s0.sort === 'old' || s0.sort === 'az' || s0.sort === 'size') SET.sort = s0.sort;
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
    if (/^video\//.test(ty) || /\.(mp4|m4v|webm|mov|3gp|mkv)$/.test(nm)) return 'video';
    if (/^audio\//.test(ty) || /\.(mp3|m4a|aac|wav|ogg|oga|opus|weba|amr)$/.test(nm)) return 'audio';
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
  function kindEmoji(k) { return k === 'pdf' ? '📄' : k === 'img' ? '🖼️' : k === 'note' ? '🗒️' : k === 'link' ? '🔗' : k === 'audio' ? '🎙️' : k === 'video' ? '🎬' : '📁'; }
  function isDoc(it) { return it.kind === 'note' || it.kind === 'link'; }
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
  /* petites icônes dessinées (traits) */
  var ICP = {
    grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/>',
    img: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-9 9"/>',
    pdf: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
    audio: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
    video: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10.5 9.2l4.5 2.8-4.5 2.8z"/>',
    note: '<path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5M8.5 9h7M8.5 12.5h4"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    file: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.9z"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/><path d="M4 12h13M21 12h-0"/>',
    dots: '<circle cx="12" cy="5.5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="18.5" r="1.4"/>'
  };
  function ico(n, sz, fill) { return '<svg class="ico" width="' + (sz || 18) + '" height="' + (sz || 18) + '" viewBox="0 0 24 24" fill="' + (fill || 'none') + '" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICP[n] || ICP.file) + '</svg>'; }
  function kindKey(it) { return isAudio(it) ? 'audio' : it.kind === 'link' && ytId(it.url) ? 'video' : ICP[it.kind] ? it.kind : 'file'; }
  function kindName(it) {
    var k = isAudio(it) ? 'audio' : it.kind;
    return { pdf: 'PDF', img: tt('Image', 'صورة'), audio: tt('Audio', 'صوت'), video: tt('Vidéo', 'فيديو'), note: tt('Note', 'ملاحظة'), link: ytId(it.url) ? 'YouTube' : tt('Lien', 'رابط') }[k] || tt('Fichier', 'ملف');
  }
  var ACCENTS = ['#38B2C9', '#F5A35C', '#F28BA0', '#6EA8F5', '#F07AA0', '#B79CFF'];
  function row(it, showPath, i) {
    var th = THUMBS[it.id], inner;
    if (th) inner = '<img src="' + th + '" alt="">';
    else if (it.kind === 'pdf') inner = '<span class="pd">PDF</span>';
    else if (it.kind === 'link' && ytId(it.url)) inner = '<img src="https://i.ytimg.com/vi/' + ytId(it.url) + '/mqdefault.jpg" alt="" onerror="this.parentNode.textContent=\'🎬\'"><span class="play">▶</span>';
    else if (isAudio(it)) inner = '🎙️';
    else if (it.kind === 'video') inner = '🎬';
    else inner = kindEmoji(it.kind);
    var where = '', info;
    if (showPath) { var p = pathOf(it.folder); where = p.map(function (x) { return x.name; }).join(' › ') + ' · '; }
    if (it.kind === 'note') { var ck = it.checks || []; info = (ck.length ? ck.filter(function (c) { return c.d; }).length + '/' + ck.length + ' ✓ • ' : '') + ((it.imgs || []).length ? '🖼️ ' + it.imgs.length + ' • ' : '') + fmtDate(it.up || it.at); }
    else if (it.kind === 'link') info = hostOf(it.url) + ' • ' + fmtDate(it.at);
    else if (isAudio(it) || it.kind === 'video') info = (it.dur ? fmtDur(it.dur) + ' • ' : '') + fmtSize(it.size) + ' • ' + fmtDate(it.at);
    else info = fmtSize(it.size) + ' • ' + fmtDate(it.at);
    var kk = kindKey(it);
    return '<div class="row r2" style="--ac:' + ACCENTS[(i || 0) % ACCENTS.length] + '">' +
      '<button class="th ' + (isAudio(it) ? 'audio' : it.kind) + '" data-act="open" data-id="' + it.id + '" data-th="' + it.id + '"' + (it.kind === 'note' ? ' style="background:' + noteBg(it.color) + '"' : '') + ' aria-label="' + esc(tt('Ouvrir', 'فتح')) + '">' + inner + '</button>' +
      '<div class="tx"><button class="nm" data-act="open" data-id="' + it.id + '">' + esc(it.title) + '</button>' +
      '<span class="sm">' + ico(kk, 14) + ' ' + esc(where) + esc(info) + '</span>' +
      '<span class="tl"><span class="kp">' + ico(kk, 15) + esc(kindName(it)) + '</span>' +
      '<button class="stb' + (it.fav ? ' on' : '') + '" data-act="favQ" data-id="' + it.id + '" aria-label="' + esc(it.fav ? tt('Retirer des favoris', 'إزالة من المفضلة') : tt('Ajouter aux favoris', 'إضافة إلى المفضلة')) + '">' + ico('star', 16, it.fav ? 'currentColor' : 'none') + '</button></span></div>' +
      '<button class="mn" data-act="menu" data-id="' + it.id + '" aria-label="' + esc(tt('Options', 'خيارات')) + '">' + ico('dots', 20, 'currentColor') + '</button></div>';
  }
  var SORTS = { new: function (a, b) { return b.at - a.at; }, old: function (a, b) { return a.at - b.at; }, az: function (a, b) { return a.title.localeCompare(b.title, 'fr', { numeric: true }); }, size: function (a, b) { return (b.size || 0) - (a.size || 0); } };
  function rowsHtml(list, showPath, keepOrder) {
    if (!keepOrder) list = list.slice().sort(SORTS[SET.sort] || SORTS.new);
    var h = '<div class="rows">' + list.map(function (it, i) { return row(it, showPath, i); }).join('') + '</div>';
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
    var cf = U.folder && FMAP[U.folder], ac = cf && cf.parent ? (COLORS[cf.color] || COLORS.bleu) : null;
    document.body.classList.toggle('infold', !!ac);
    if (ac) { document.body.style.setProperty('--acc1', ac[0]); document.body.style.setProperty('--acc', ac[1]); }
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
    if (ITEMS.length >= 3 && Date.now() - (SET.lastBackup || 0) > 14 * 864e5) h += '<button class="bkrem" data-act="tab" data-t="prof">💾 ' + (SET.lastBackup ? tt('Dernière sauvegarde il y a plus de 2 semaines. Sauvegarder ?', 'آخر نسخة منذ أكثر من أسبوعين. حفظ نسخة؟') : tt('Pensez à sauvegarder votre bibliothèque', 'لا تنسي حفظ نسخة من مكتبتك')) + ' <span>›</span></button>';
    h += '<div class="sec"><h2>' + tt('Mes matières', 'موادي') + '</h2><button data-act="tab" data-t="etudes">' + tt('Voir tout', 'عرض الكل') + '</button></div>' +
      '<div class="fgrid">' + subs.slice(0, 5).map(tile).join('') + addTile(tt('Ajouter une matière', 'إضافة مادة')) + '</div>' +
      '<div class="sec"><h2>' + tt('Raccourcis', 'اختصارات') + '</h2></div>' +
      '<div class="fgrid g4">' +
      '<button class="short" style="background:#EFE9FF" data-act="openF" data-id="k:pdf"><span class="e">📄</span>' + tt('Mes PDF', 'ملفات PDF') + '</button>' +
      '<button class="short" style="background:#E2F5EC" data-act="openF" data-id="k:img"><span class="e">🖼️</span>' + tt('Mes Images', 'صوري') + '</button>' +
      '<button class="short" style="background:#E5F0FF" data-act="openF" data-id="k:audio"><span class="e">🎙️</span>' + tt('Mes audios', 'تسجيلاتي') + '</button>' +
      '<button class="short" style="background:#F3E6FB" data-act="openF" data-id="k:video"><span class="e">🎬</span>' + tt('Mes vidéos', 'فيديوهاتي') + '</button>' +
      '<button class="short" style="background:#FFF1C2" data-act="openF" data-id="k:note"><span class="e">🗒️</span>' + tt('Mes notes', 'ملاحظاتي') + '</button>' +
      '<button class="short" style="background:#E8F7F3" data-act="openF" data-id="k:link"><span class="e">🔗</span>' + tt('Mes liens', 'روابطي') + '</button>' +
      '<button class="short" style="background:#FFE6EE" data-act="openF" data-id="k:file"><span class="e">📁</span>' + tt('Autres', 'أخرى') + '</button>' +
      '<button class="short" style="background:#FFF6D6" data-act="tab" data-t="fav"><span class="e">⭐</span>' + tt('Favoris', 'المفضلة') + '</button>' +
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
      var extra = (it.text || '') + ' ' + (it.checks || []).map(function (c) { return c.t; }).join(' ') + ' ' + (it.url || '') + ' ' + (it.memo || '');
      return (it.title + ' ' + (it.name || '') + ' ' + p + ' ' + extra).toLowerCase().indexOf(q) >= 0;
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
      '<div class="card"><h3>💾 ' + tt('Sauvegarde', 'النسخة الاحتياطية') + '</h3>' +
      '<p style="font-size:12.5px;color:var(--muted);line-height:1.6;margin:0 0 10px">🔒 ' + tt('Vos fichiers sont uniquement dans ce téléphone. Faites une sauvegarde régulièrement et gardez-la dans Google Drive.', 'ملفاتك في هذا الهاتف فقط. احفظي نسخة بانتظام وضعيها في Google Drive.') + '<br>' +
      tt('Dernière sauvegarde : ', 'آخر نسخة: ') + '<b>' + (SET.lastBackup ? esc(fmtDate(SET.lastBackup)) : tt('jamais', 'لم تُحفظ بعد')) + '</b></p>' +
      '<div class="btns" style="margin-top:0"><button class="b pr full" data-act="bkOpen">💾 ' + tt('Sauvegarder ma bibliothèque', 'حفظ نسخة من مكتبتي') + '</button>' +
      '<button class="b sec full" data-act="rsOpen">📥 ' + tt('Restaurer une sauvegarde', 'استرجاع نسخة') + '</button></div></div>';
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
      var k = id.slice(2), lb = k === 'pdf' ? tt('Mes PDF', 'ملفات PDF') : k === 'img' ? tt('Mes Images', 'صوري') : k === 'note' ? tt('Mes notes', 'ملاحظاتي') : k === 'link' ? tt('Mes liens', 'روابطي') : k === 'audio' ? tt('Mes audios', 'تسجيلاتي') : k === 'video' ? tt('Mes vidéos', 'فيديوهاتي') : tt('Mes fichiers', 'ملفاتي');
      var l = ITEMS.filter(function (it) { return it.kind === k || (k === 'video' && it.kind === 'link' && ytId(it.url)) || (k === 'audio' && isAudio(it)); });
      return '<div class="hdr">' + back + '<span class="t">' + esc(lb) + ' <small>(' + l.length + ')</small></span><span class="ib"></span></div>' +
        (l.length ? rowsHtml(l, true) : '<div class="empty">' + tt('Rien pour l\'instant.', 'لا شيء حاليًا.') + '</div>');
    }
    var f = FMAP[id];
    if (!f) { U.folder = null; FSTACK = []; return homeView(); }
    var p = pathOf(id), title = p.length > 1 ? '<small>' + esc(p[p.length - 2].name) + ' › </small>' + esc(f.name) : esc(f.emoji + ' ' + f.name);
    if (f.parent) return subFolderView(f, p, back);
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
      var c = { all: its.length, pdf: 0, img: 0, audio: 0, video: 0, note: 0, link: 0, file: 0 };
      its.forEach(function (it) { c[it.kind]++; });
      var shown = its.filter(function (it) { return U.kind === 'all' || it.kind === U.kind; });
      if (ch.length || !f.parent) h += '<div class="sec"><h2>' + tt('Fichiers', 'الملفات') + '</h2></div>';
      h += '<div class="chips">' + [['all', tt('Tous', 'الكل')], ['pdf', 'PDF'], ['img', tt('Images', 'صور')], ['audio', tt('Audios', 'صوتيات')], ['video', tt('Vidéos', 'فيديو')], ['note', tt('Notes', 'ملاحظات')], ['link', tt('Liens', 'روابط')], ['file', tt('Autres', 'أخرى')]].filter(function (x) { return x[0] === 'all' || c[x[0]]; })
        .map(function (x) { return '<button class="chip' + (U.kind === x[0] ? ' on' : '') + '" data-act="kind" data-k="' + x[0] + '">' + ico(x[0] === 'all' ? 'grid' : x[0], 16) + esc(x[1]) + '<b>' + c[x[0]] + '</b></button>'; }).join('') + '</div>';
      if (shown.length) h += rowsHtml(shown, f.sys === 'fav');
      else h += '<div class="empty"><span class="big">' + esc(f.emoji || '📁') + '</span>' +
        (f.sys === 'fav' ? tt('Aucun favori dans cette matière.', 'لا توجد مفضلة في هذه المادة.') : tt('Ce dossier est vide.<br>Appuyez sur ＋ pour ajouter un fichier.', 'هذا المجلد فارغ.<br>اضغطي على ＋ لإضافة ملف.')) + '</div>';
    }
    return h;
  }

  /* dossier dans une matière (ex. Cardiologie › Images) : bandeau illustré, filtres, recherche, tri (maquette d'Ib) */
  var KINDS = [['all', 'Tous', 'الكل'], ['pdf', 'PDF', 'PDF'], ['img', 'Images', 'صور'], ['audio', 'Audios', 'صوتيات'], ['video', 'Vidéos', 'فيديو'], ['note', 'Notes', 'ملاحظات'], ['link', 'Liens', 'روابط'], ['file', 'Autres', 'أخرى']];
  function subFolderView(f, p, back) {
    var id = f.id, top = p[0], par = p[p.length - 2];
    var ch = f.sys === 'fav' ? [] : kids(id), its = itemsIn(id);
    var c = { all: its.length, pdf: 0, img: 0, audio: 0, video: 0, note: 0, link: 0, file: 0 };
    its.forEach(function (it) { c[isAudio(it) ? 'audio' : it.kind]++; });
    if (U.kind !== 'all' && !c[U.kind]) U.kind = 'all';
    var shown = its.filter(function (it) { return U.kind === 'all' || (isAudio(it) ? 'audio' : it.kind) === U.kind; });
    var tc = COLORS[top.color] || COLORS.rose, timg = top.img && THUMBS['f_' + top.id];
    var h = '<div class="fban" style="--tc1:' + tc[0] + ';--tc2:' + tc[1] + '">' +
      '<span class="dec" style="left:-6px;bottom:44px;font-size:40px;transform:rotate(18deg)">🌿</span><span class="dec" style="right:-4px;bottom:50px;font-size:40px;transform:scaleX(-1) rotate(10deg)">🌿</span>' +
      '<span class="dec" style="left:26%;top:52px;font-size:13px">💗</span><span class="dec" style="right:30%;top:96px;font-size:15px">💗</span><span class="dec" style="right:42%;top:16px;font-size:11px">💗</span>' +
      '<div class="frow">' + back + '<span style="flex:1"></span>' +
      '<button class="ib soft rnd" data-act="fsFocus" aria-label="' + esc(tt('Rechercher', 'بحث')) + '">' + ico('search', 22) + '</button>' +
      '<button class="ib soft rnd" data-act="fmenu" data-id="' + id + '" aria-label="' + esc(tt('Options du dossier', 'خيارات المجلد')) + '">' + ico('dots', 22, 'currentColor') + '</button></div>' +
      '<div class="ftitle"><span class="art" data-fimg="' + top.id + '">' + (timg ? '<img src="' + timg + '" alt="">' : esc(top.emoji || '📁')) + '</span>' +
      '<span class="tt"><span class="l1">' + esc(par.emoji || '') + ' ' + esc(par.name) + '</span><span class="l2"><span class="flip">›</span> ' + esc(f.name) + '</span></span></div>' +
      '<div class="chips fchips">' + KINDS.filter(function (x) { return x[0] === 'all' || c[x[0]] || x[0] === U.kind; }).map(function (x) {
        return '<button class="chip' + (U.kind === x[0] ? ' on' : '') + '" data-act="kind" data-k="' + x[0] + '">' + ico(x[0] === 'all' ? 'grid' : x[0], 19) + esc(tt(x[1], x[2])) + '<b>' + c[x[0]] + '</b></button>';
      }).join('') + '</div></div>';
    h += '<div class="fpanel"><div class="srow"><label class="search s2">' + ico('search', 20) + '<input id="fq" type="search" autocomplete="off" value="' + esc(U.fq) + '" placeholder="' + esc(tt('Rechercher dans ce dossier…', 'ابحثي في هذا المجلد…')) + '"></label>' +
      '<button class="ib soft rnd sortb" data-act="sortSheet" aria-label="' + esc(tt('Trier', 'ترتيب')) + '">' + ico('sliders', 22) + '</button></div>';
    if (U.fq.trim()) return h + '<div id="results">' + searchResults(U.fq, id) + '</div></div>';
    if (ch.length) h += '<div class="fgrid" style="margin-bottom:12px">' + ch.map(tile).join('') + '</div>';
    if (shown.length) h += rowsHtml(shown, f.sys === 'fav');
    else if (!ch.length) h += '<div class="empty"><span class="big">' + esc(f.emoji || '📁') + '</span>' +
      (f.sys === 'fav' ? tt('Aucun favori dans cette matière.', 'لا توجد مفضلة في هذه المادة.') : tt('Ce dossier est vide.<br>Appuyez sur ＋ pour ajouter un fichier.', 'هذا المجلد فارغ.<br>اضغطي على ＋ لإضافة ملف.')) + '</div>';
    return h + '</div>';
  }
  function sortSheet() {
    var o = [['new', tt('Plus récents d\'abord', 'الأحدث أولًا')], ['old', tt('Plus anciens d\'abord', 'الأقدم أولًا')], ['az', tt('Nom (A → Z)', 'الاسم (أ → ي)')], ['size', tt('Taille (plus gros d\'abord)', 'الحجم (الأكبر أولًا)')]];
    sheet('<h2>' + tt('Trier les fichiers', 'ترتيب الملفات') + '</h2><div class="opts">' + o.map(function (x) {
      return '<button class="opt' + (SET.sort === x[0] ? ' on' : '') + '" data-act="setSort" data-s="' + x[0] + '"><span class="e">' + (SET.sort === x[0] ? '✓' : '') + '</span><span>' + x[1] + '</span></button>';
    }).join('') + '</div>');
  }

  /* ---------- aperçus ---------- */
  var BUSY = {};
  function loadThumbs(list) {
    list.forEach(function (it) {
      if (THUMBS[it.id] !== undefined || BUSY[it.id] || (it.kind !== 'img' && it.kind !== 'pdf' && it.kind !== 'video')) return;
      BUSY[it.id] = 1;
      getBlob('thumbs', it.id).then(function (b) {
        if (b) return b;
        if (it.kind !== 'img' && it.kind !== 'pdf' && it.kind !== 'video') return null;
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
  function imgThumb(blob, W, q) {
    return new Promise(function (ok) {
      var url = URL.createObjectURL(blob), im = new Image();
      im.onload = function () {
        var r = Math.min(1, W / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(im.naturalWidth * r)); cv.height = Math.max(1, Math.round(im.naturalHeight * r));
        cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url); canvasToBlob(cv, q).then(ok);
      };
      im.onerror = function () { URL.revokeObjectURL(url); ok(null); };
      im.src = url;
    });
  }
  function makeThumb(kind, blob) {
    if (kind === 'img') return imgThumb(blob, 360);
    if (kind === 'video') {
      return new Promise(function (ok) {
        var v = document.createElement('video'), url = URL.createObjectURL(blob), done = false;
        function fin(b) { if (done) return; done = true; URL.revokeObjectURL(url); v.removeAttribute('src'); try { v.load(); } catch (e) { } ok(b); }
        v.muted = true; v.playsInline = true; v.preload = 'auto';
        v.addEventListener('loadeddata', function () { try { v.currentTime = Math.min(1, (v.duration || 2) / 3); } catch (e) { fin(null); } });
        v.addEventListener('seeked', function () {
          var W = 360, r = Math.min(1, W / (v.videoWidth || W)), cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round((v.videoWidth || 320) * r)); cv.height = Math.max(1, Math.round((v.videoHeight || 180) * r));
          try { cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height); canvasToBlob(cv).then(fin); } catch (e) { fin(null); }
        });
        v.addEventListener('error', function () { fin(null); });
        setTimeout(function () { fin(null); }, 8000);
        v.src = url;
      });
    }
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
  function scrollTree() { var tr = $('tree'), on = tr && tr.querySelector('.on'); if (on) tr.scrollTop = Math.max(0, on.offsetTop - tr.clientHeight / 2); }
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
      '<button class="opt" data-act="newNote"><span class="e">🗒️</span><span>' + tt('Note écrite', 'ملاحظة كتابية') + '<small>' + tt('Texte et cases à cocher', 'نص وخانات ✓') + '</small></span></button>' +
      '<button class="opt" data-act="newLink"><span class="e">🔗</span><span>' + tt('Lien', 'رابط') + '<small>' + tt('Site, vidéo YouTube, Drive…', 'موقع، فيديو يوتيوب، درايف…') + '</small></span></button>' +
      '<button class="opt" data-act="newAudio"><span class="e">🎙️</span><span>' + tt('Note vocale', 'ملاحظة صوتية') + '<small>' + tt('Enregistrer avec le micro', 'سجّلي بالميكروفون') + '</small></span></button>' +
      '</div>');
  }

  /* ---------- ajout de fichiers ---------- */
  var PENDING = [];
  function addSheet(files) {
    PENDING = files; PICK = defaultDest();
    /* dans une matière : images → Images, vidéos → Vidéos, audios → Audios, PDF → Résumés */
    var cf = PICK && FMAP[PICK], ks = {}; files.forEach(function (f) { ks[kindOf(f)] = 1; });
    var only = Object.keys(ks).length === 1 ? Object.keys(ks)[0] : '', want = { img: 'images', video: 'videos', audio: 'audios', pdf: 'resumes' }[only];
    if (cf && !cf.parent && want) kids(cf.id).forEach(function (k) { if (k.sys === want) PICK = k.id; });
    var tot = 0; files.forEach(function (f) { tot += f.size; });
    var big = files.some(function (f) { return f.size > 50 * 1048576 || /^video\//.test(f.type); });
    sheet('<h2>' + tt('Ajouter ' + nFiles(files.length), 'إضافة ' + nFiles(files.length)) + ' · ' + esc(fmtSize(tot)) + '</h2>' +
      '<ul class="list-f">' + files.map(function (f) { return '<li>' + kindEmoji(kindOf(f)) + ' ' + esc(f.name) + ' <small>(' + esc(fmtSize(f.size)) + ')</small></li>'; }).join('') + '</ul>' +
      (big ? '<div class="warn">⚠️ ' + tt('Fichier volumineux : il prendra beaucoup de place dans le téléphone. Pour les vidéos, il vaut mieux garder un lien (YouTube, Drive).', 'ملف كبير: سيأخذ مساحة كبيرة في الهاتف. للفيديوهات، الأفضل حفظ رابط (يوتيوب، درايف).') + '</div>' : '') +
      (files.length === 1 ? '<label for="fTitle">' + tt('Titre', 'العنوان') + '</label><input type="text" id="fTitle" value="' + esc(baseName(files[0].name)) + '">' : '') +
      '<label>' + tt('Ranger dans le dossier :', 'ضعيه في المجلد:') + '</label>' + treeHtml() +
      '<div class="btns"><button class="b sec" data-act="close">' + tt('Annuler', 'إلغاء') + '</button><button class="b pr" data-act="doAdd">' + tt('Enregistrer', 'حفظ') + '</button></div>');
    scrollTree();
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
      noteImgs(it).forEach(function (k) { reads.push(getBlob('blobs', k).then(function (b) { keep.blobs[k] = b; })); });
    });
    fs.forEach(function (x) { if (x.img) reads.push(getBlob('thumbs', 'f_' + x.id).then(function (b) { keep.thumbs['f_' + x.id] = b; })); });
    Promise.all(reads).then(function () {
      return tx(['items', 'blobs', 'thumbs', 'folders'], 'readwrite', function (t) {
        its.forEach(function (it) { t.objectStore('items').delete(it.id); t.objectStore('blobs').delete(it.id); t.objectStore('thumbs').delete(it.id); noteImgs(it).forEach(function (k) { t.objectStore('blobs').delete(k); }); });
        fs.forEach(function (x) { t.objectStore('folders').delete(x.id); t.objectStore('thumbs').delete('f_' + x.id); });
      });
    }).then(function () {
      if (U.folder && st[U.folder]) { var nb = 0; while (U.folder && st[U.folder] && FSTACK.length) { U.folder = FSTACK.pop(); nb++; } if (nb) { SKIPPOP++; try { history.go(-nb); } catch (e) { SKIPPOP--; } } if (U.folder && st[U.folder]) U.folder = null; }
      return refresh();
    }).then(function () {
      toast(tt('Dossier supprimé', 'تم حذف المجلد'), function () {
        tx(['items', 'blobs', 'thumbs', 'folders'], 'readwrite', function (t) {
          keep.fs.forEach(function (x) { t.objectStore('folders').put(x); });
          keep.its.forEach(function (it) { t.objectStore('items').put(it); if (keep.blobs[it.id]) t.objectStore('blobs').put(keep.blobs[it.id], it.id); noteImgs(it).forEach(function (k) { if (keep.blobs[k]) t.objectStore('blobs').put(keep.blobs[k], k); }); });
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
    var what = type === 'item' ? (find(id) || {}).title : (FMAP[id] || {}).name;
    sheet('<h2>' + tt('Déplacer vers…', 'نقل إلى…') + '</h2>' + (what ? '<p class="mvw">' + (type === 'item' ? '📄 ' : '📁 ') + esc(what) + '</p>' : '') + treeHtml(type === 'folder' ? id : null) +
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

  /* ---------- notes écrites (post-it) ----------
     item note : {id, kind:'note', title, text, checks:[{t, d}], color, folder, fav, at, up, size:0} */
  var NCOL = { jaune: '#FFF1C2', rose: '#FFDDE6', menthe: '#D5F5EA', ciel: '#DCEEFF', lavande: '#ECE3FF', bleu: '#CFE0FF' };
  var NE = null;
  function noteBg(c) { return NCOL[c] || NCOL.jaune; }
  /* dossier par défaut pour une note / un lien : dans une matière, son dossier « Mes notes » / « Liens utiles » */
  function destFor(sys) {
    var d = defaultDest(), f = d && FMAP[d];
    if (f && !f.parent) kids(f.id).forEach(function (k) { if (k.sys === sys) d = k.id; });
    return d;
  }
  /* si aucun dossier n'est connu (accueil), on le demande d'abord */
  var AFTERPICK = null;
  function chooseFolderThen(title, cb) {
    PICK = ''; AFTERPICK = cb;
    sheet('<h2>' + title + '</h2><label>' + tt('Dans quel dossier ?', 'في أي مجلد؟') + '</label>' + treeHtml() +
      '<div class="btns"><button class="b sec" data-act="close">' + tt('Annuler', 'إلغاء') + '</button><button class="b pr" data-act="afterPick">' + tt('Continuer', 'متابعة') + '</button></div>');
  }
  function newNote(text) {
    var d = destFor('notes');
    if (d) { openNote(null, d, text); return; }
    chooseFolderThen(tt('Nouvelle note', 'ملاحظة جديدة'), function (fid) { openNote(null, fid, text); });
  }
  function openNote(id, folder, text) {
    var it = id ? find(id) : null;
    if (it) markOpened(it);
    NE = it ? { id: it.id, folder: it.folder, title: it.title || '', text: it.text || '', checks: (it.checks || []).map(function (c) { return { t: c.t, d: !!c.d }; }), color: it.color || 'jaune', imgs: noteImgs(it).map(function (k) { return { k: k, url: '' }; }), rm: [], dirty: false }
      : { id: null, folder: folder, title: '', text: text || '', checks: [], color: 'jaune', imgs: [], rm: [], dirty: !!text };
    $('viewer').innerHTML = '<div class="vw ne" id="ne"></div>';
    pushLayer(closeNote);
    drawNote();
    loadNImgs();
    if (!it && !text) setTimeout(function () { var t = $('neTitle'); if (t) t.focus(); }, 50);
  }
  function drawNote(focusIdx) {
    var e = NE; if (!e) return;
    var p = pathOf(e.folder).map(function (x) { return x.name; }).join(' › ');
    var done = e.checks.filter(function (c) { return c.d; }).length;
    $('ne').innerHTML = '<div class="bar">' +
      '<button class="ib" data-act="vclose" aria-label="' + esc(tt('Retour', 'رجوع')) + '"><svg class="flip" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>' +
      '<div class="t" style="text-align:center">' + tt('Mes notes', 'ملاحظاتي') + '</div>' +
      (e.id ? '<button class="ib" data-act="menu" data-id="' + e.id + '" aria-label="' + esc(tt('Options', 'خيارات')) + '">⋮</button>' : '') +
      '<button class="ib ok" data-act="noteOk" aria-label="' + esc(tt('Enregistrer', 'حفظ')) + '">✓</button></div>' +
      '<div class="body"><div class="postit" style="background:' + noteBg(e.color) + '"><span class="pin">📌</span>' +
      '<input id="neTitle" class="nt" maxlength="120" value="' + esc(e.title) + '" placeholder="' + esc(tt('Titre… (ex. À retenir !)', 'العنوان… (مثال: À retenir !)')) + '">' +
      '<textarea id="neText" rows="3" placeholder="' + esc(tt('Écrivez ici…', 'اكتبي هنا…')) + '">' + esc(e.text) + '</textarea>' +
      '<div class="cks">' + e.checks.map(function (c, i) {
        return '<div class="ck' + (c.d ? ' d' : '') + '"><button class="box" data-act="nCheck" data-i="' + i + '" aria-label="✓">' + (c.d ? '✓' : '') + '</button>' +
          '<input data-ck="' + i + '" value="' + esc(c.t) + '" placeholder="' + esc(tt('Élément…', 'عنصر…')) + '"><button class="x" data-act="nDelCk" data-i="' + i + '" aria-label="' + esc(tt('Retirer', 'إزالة')) + '">✕</button></div>';
      }).join('') + '</div>' +
      '<div class="nimgs" id="nImgs">' + nImgsHtml() + '</div>' +
      '<button class="addck" data-act="nAddCk">☐ ＋ ' + tt('Ajouter une case à cocher', 'إضافة خانة ✓') + '</button>' +
      '<button class="addck" data-act="nAddImg">🖼️ ＋ ' + tt('Ajouter une image', 'إضافة صورة') + '</button>' +
      (e.checks.length ? '<div class="prog">' + done + ' / ' + e.checks.length + ' ✓</div>' : '') +
      '<span class="heart">♡</span></div>' +
      '<div class="ncols">' + Object.keys(NCOL).map(function (k) { return '<button data-act="nColor" data-c="' + k + '" class="' + (e.color === k ? 'on' : '') + '" style="background:' + NCOL[k] + '" aria-label="' + k + '"></button>'; }).join('') + '</div>' +
      '<button class="nfold" data-act="nFolder">📁 ' + esc(p || tt('Choisir un dossier', 'اختاري مجلدًا')) + ' <small>· ' + tt('changer', 'تغيير') + '</small></button>' +
      '</div>';
    grow($('neText'));
    if (focusIdx != null) { var el = document.querySelector('[data-ck="' + focusIdx + '"]'); if (el) el.focus(); }
  }
  function grow(t) { if (!t) return; t.style.height = 'auto'; t.style.height = Math.max(70, t.scrollHeight + 2) + 'px'; }
  function noteEmpty(e) { return !e.title.trim() && !e.text.trim() && !e.checks.some(function (c) { return c.t.trim(); }) && !(e.imgs || []).length; }
  /* ---------- images dans une note ----------
     note.imgs = [clé, …] ; chaque image est rangée dans la table blobs sous sa propre clé (« ni_… »).
     Une image retirée n'est effacée qu'à l'enregistrement de la note (bouton « Annuler » avant). */
  function noteImgs(it) { return it && it.kind === 'note' && Array.isArray(it.imgs) ? it.imgs.filter(function (k) { return typeof k === 'string' && k; }) : []; }
  function nImgsHtml() {
    var e = NE; if (!e || !e.imgs.length) return '';
    return e.imgs.map(function (m, i) {
      return '<div class="nim"><button class="v" data-act="nImgView" data-i="' + i + '" aria-label="' + esc(tt('Voir l\'image', 'عرض الصورة')) + '">' + (m.url ? '<img src="' + m.url + '" alt="">' : (m.miss ? '⚠️' : '…')) + '</button>' +
        '<button class="x" data-act="nImgDel" data-i="' + i + '" aria-label="' + esc(tt('Retirer l\'image', 'إزالة الصورة')) + '">✕</button></div>';
    }).join('');
  }
  function drawNImgs() { var el = $('nImgs'); if (el) el.innerHTML = nImgsHtml(); }
  function loadNImgs() {
    var e = NE; if (!e) return;
    e.imgs.forEach(function (m) {
      if (m.url || m.blob) return;
      getBlob('blobs', m.k).then(function (b) { if (NE !== e) return; if (b) { m.blob = b; m.url = URL.createObjectURL(b); } else m.miss = true; drawNImgs(); }).catch(function () { });
    });
  }
  function freeNImgs(e) { (e && e.imgs || []).forEach(function (m) { if (m.url) { try { URL.revokeObjectURL(m.url); } catch (x) { } } }); }
  function addNImgs(files) {
    var e = NE; if (!e) return;
    var list = files.filter(function (f) { return /^image\//.test(f.type || '') || /\.(jpe?g|png|webp|gif|heic)$/i.test(f.name || ''); });
    if (!list.length) { toast(tt('Choisissez une image', 'اختاري صورة')); return; }
    var chain = Promise.resolve();
    list.forEach(function (f) {
      chain = chain.then(function () {
        /* une grande photo est réduite (2000 px) pour ne pas remplir le téléphone */
        return (f.size > 1500000 ? imgThumb(f, 2000, 0.88) : Promise.resolve(f)).then(function (b) {
          if (NE !== e) return;
          if (!b) { toast(tt('Image illisible', 'تعذّرت قراءة الصورة')); return; }
          e.imgs.push({ k: 'ni_' + uid(), blob: b, url: URL.createObjectURL(b), nw: true }); e.dirty = true; drawNImgs();
        });
      });
    });
    chain.then(function () { var el = $('nImgs'); if (el && el.lastChild && el.lastChild.scrollIntoView) el.lastChild.scrollIntoView({ block: 'nearest' }); });
  }
  function delNImg(i) {
    var e = NE; if (!e || !e.imgs[i]) return;
    var m = e.imgs.splice(i, 1)[0]; e.dirty = true; drawNImgs();
    toast(tt('Image retirée', 'تمت إزالة الصورة'), function () { if (NE !== e) return; e.imgs.splice(Math.min(i, e.imgs.length), 0, m); drawNImgs(); });
  }
  var NIV = null;
  function viewNImg(i) {
    var m = NE && NE.imgs[i]; if (!m || !m.url) return;
    var d = document.createElement('div'); d.className = 'nimv'; d.id = 'nimv';
    d.innerHTML = '<button class="ib cl" data-act="nImgClose" aria-label="' + esc(tt('Fermer', 'إغلاق')) + '">✕</button><div class="sc"><img src="' + m.url + '" alt="" data-act="nImgZoom"></div>';
    document.body.appendChild(d); NIV = d;
    pushLayer(function () { if (NIV && NIV.parentNode) NIV.parentNode.removeChild(NIV); NIV = null; });
  }
  function saveNote(e) {
    var old = e.id ? find(e.id) : null, now = Date.now();
    var n = {}; if (old) for (var k in old) n[k] = old[k];
    n.id = e.id || uid(); n.kind = 'note'; n.folder = e.folder; n.color = e.color;
    n.title = e.title.trim().slice(0, 120) || (e.text.trim().split('\n')[0] || '').slice(0, 60) || tt('Note', 'ملاحظة');
    n.text = e.text; n.checks = e.checks.filter(function (c) { return c.t.trim(); }).map(function (c) { return { t: c.t.trim(), d: !!c.d }; });
    n.size = 0; n.name = ''; n.type = ''; if (!old) { n.at = now; n.fav = false; n.subj = ''; }
    n.up = now; n.op = now;
    n.imgs = (e.imgs || []).map(function (m) { return m.k; });
    var keep = {}; n.imgs.forEach(function (k) { keep[k] = 1; });
    var gone = noteImgs(old).filter(function (k) { return !keep[k]; });
    SET.last = e.folder; saveSet();
    return tx(['items', 'blobs'], 'readwrite', function (t) {
      t.objectStore('items').put(n);
      (e.imgs || []).forEach(function (m) { if (m.nw && m.blob) t.objectStore('blobs').put(m.blob, m.k); });
      gone.forEach(function (k) { t.objectStore('blobs').delete(k); });
    });
  }
  function closeNote() {
    var e = NE; NE = null; $('viewer').innerHTML = '';
    setTimeout(function () { freeNImgs(e); }, 1000);
    if (e && !e.deleted && e.dirty && !(noteEmpty(e) && !e.id)) {
      saveNote(e).then(refresh).then(function () { toast(tt('Note enregistrée ✓', 'تم حفظ الملاحظة ✓')); }).catch(function () { toast(tt('Erreur d\'enregistrement', 'خطأ في الحفظ')); });
    } else render();
  }

  /* ---------- liens ----------
     item lien : {id, kind:'link', title, url, folder, fav, at, size:0} */
  function ytId(u) {
    var m = String(u || '').match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
    return m ? m[1] : '';
  }
  function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } }
  function normUrl(u) {
    u = String(u || '').trim(); if (!u) return '';
    var m = u.match(/https?:\/\/\S+/i); if (m) return m[0];
    if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(u)) return 'https://' + u;
    return '';
  }
  var LE = null; // lien en cours d'édition
  function linkSheet(id, pre) {
    var it = id ? find(id) : null;
    LE = it ? { id: it.id } : { id: null };
    PICK = it ? it.folder : destFor('liens');
    if (!it) LE.auto = PICK;
    pre = pre || {};
    sheet('<h2>🔗 ' + (it ? tt('Modifier le lien', 'تعديل الرابط') : tt('Nouveau lien', 'رابط جديد')) + '</h2>' +
      '<label for="lUrl">' + tt('Adresse (URL)', 'العنوان (الرابط)') + '</label>' +
      '<div style="display:flex;gap:6px"><input type="text" id="lUrl" inputmode="url" autocomplete="off" value="' + esc(it ? it.url : (pre.url || '')) + '" placeholder="https://…" style="flex:1">' +
      (navigator.clipboard && navigator.clipboard.readText ? '<button class="b sec" data-act="lPaste" style="flex:none;min-width:0">📋 ' + tt('Coller', 'لصق') + '</button>' : '') + '</div>' +
      '<label for="lTitle">' + tt('Titre (facultatif)', 'العنوان (اختياري)') + '</label><input type="text" id="lTitle" maxlength="120" value="' + esc(it ? it.title : (pre.title || '')) + '" placeholder="' + esc(tt('ex. Cours ECG en vidéo', 'مثال: Cours ECG en vidéo')) + '">' +
      '<label>' + tt('Ranger dans le dossier :', 'ضعيه في المجلد:') + '</label>' + treeHtml() +
      '<div class="btns"><button class="b sec" data-act="close">' + tt('Annuler', 'إلغاء') + '</button><button class="b pr" data-act="lSave">' + tt('Enregistrer', 'حفظ') + '</button></div>');
    scrollTree();
  }
  function saveLink() {
    var url = normUrl($('lUrl').value);
    if (!url) { toast(tt('Adresse invalide', 'الرابط غير صحيح')); return; }
    if (!PICK || !FMAP[PICK]) { toast(tt('Choisissez un dossier', 'اختاري مجلدًا')); return; }
    var title = ($('lTitle').value || '').trim().slice(0, 120);
    if (LE && LE.auto && PICK === LE.auto && ytId(url) && FMAP[PICK] && FMAP[PICK].sys === 'liens') kids(FMAP[PICK].parent).forEach(function (k) { if (k.sys === 'videos') PICK = k.id; });
    var old = LE && LE.id ? find(LE.id) : null, n = {};
    if (old) for (var k in old) n[k] = old[k];
    else { n.id = uid(); n.kind = 'link'; n.at = Date.now(); n.fav = false; n.size = 0; n.name = ''; n.type = ''; n.subj = ''; }
    n.url = url; n.title = title || (ytId(url) ? tt('Vidéo YouTube', 'فيديو يوتيوب') : hostOf(url)); n.folder = PICK;
    SET.last = PICK; saveSet();
    closeSheet();
    putRecs('items', [n]).then(refresh).then(function () { toast(old ? tt('Modifié ✓', 'تم التعديل ✓') : tt('Lien enregistré ✓', 'تم حفظ الرابط ✓')); }).catch(function () { toast(tt('Erreur d\'enregistrement', 'خطأ في الحفظ')); });
  }
  function openLink(it, ext) {
    if (!ext && ytId(it.url)) { openYt(it); return; }
    markOpened(it);
    /* lien ouvert dans un nouvel onglet : l'application reste ouverte derrière */
    var a = document.createElement('a'); a.href = it.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(render, 300);
  }

  /* partage depuis une autre application (Android : « Partager » → Ma Bibliothèque) */
  function handleShareIn() {
    var q; try { q = new URLSearchParams(location.search); } catch (e) { return; }
    if (!q.has('url') && !q.has('text') && !q.has('title')) return;
    var title = q.get('title') || '', text = q.get('text') || '', url = normUrl(q.get('url') || '') || normUrl(text);
    try { history.replaceState(null, '', location.pathname); } catch (e) { }
    if (url) linkSheet(null, { url: url, title: title });
    else if (text || title) newNote((title ? title + '\n' : '') + text);
  }

  /* ---------- notes vocales : enregistrer ----------
     item audio : {id, kind:'audio', title, name, type, size, dur (secondes), pos (dernière position écoutée), memo (note écrite), folder, fav, at} */
  function isAudio(it) { return it.kind === 'audio' || (it.kind === 'file' && (/^audio\//.test(it.type || '') || /\.(mp3|m4a|aac|wav|ogg|oga|opus|weba|amr|3gp)$/i.test(it.name || ''))); }
  function fmtDur(s) {
    s = Math.max(0, Math.floor(s || 0)); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (x < 10 ? '0' : '') + x;
  }
  var REC = null;
  var MIC = '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true"><rect x="8.5" y="2" width="7" height="13" rx="3.5"/><path d="M5 11a7 7 0 0 0 14 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M12 18v3M8.5 21.5h7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  function newAudio() {
    if (!navigator.mediaDevices || !window.MediaRecorder) { toast(tt('L\'enregistrement n\'est pas possible sur ce navigateur', 'التسجيل غير ممكن على هذا المتصفح')); return; }
    var d = destFor('audios');
    if (d) { openRecorder(d); return; }
    chooseFolderThen(tt('Nouvelle note vocale', 'ملاحظة صوتية جديدة'), function (fid) { openRecorder(fid); });
  }
  function openRecorder(folder) {
    REC = { state: 'idle', folder: folder, chunks: [], acc: 0, t0: 0, title: tt('Note vocale', 'ملاحظة صوتية') + ' ' + new Date().toLocaleDateString(SET.lang === 'ar' ? 'ar-DZ' : 'fr-FR', { day: '2-digit', month: '2-digit' }) + ' ' + new Date().toTimeString().slice(0, 5) };
    $('viewer').innerHTML = '<div class="vw aud" id="rec"></div>';
    pushLayer(closeRecorder);
    drawRec();
  }
  function recElapsed() { return REC ? (REC.acc + (REC.state === 'rec' ? Date.now() - REC.t0 : 0)) / 1000 : 0; }
  function drawRec() {
    var r = REC; if (!r || !$('rec')) return;
    var back = '<button class="ib" data-act="vclose" aria-label="' + esc(tt('Retour', 'رجوع')) + '"><svg class="flip" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>';
    var bars = ''; for (var i = 0; i < 9; i++) bars += '<i></i>';
    var h = '<div class="bar">' + back + '<div class="t" style="text-align:center">' + tt('Note vocale', 'ملاحظة صوتية') + '</div><span class="ib"></span></div><div class="body abody">' +
      '<div class="mic' + (r.state === 'rec' ? ' live' : '') + '"><div class="wv l" id="wvL">' + bars + '</div><span class="mi">' + MIC + '</span><div class="wv r" id="wvR">' + bars + '</div></div>' +
      '<div class="atime" id="rTime">' + fmtDur(recElapsed()) + '</div>' +
      '<div class="ast">' + (r.state === 'idle' ? tt('Appuyez sur le bouton pour commencer', 'اضغطي على الزر للبدء') : r.state === 'rec' ? '● ' + tt('Enregistrement…', 'جارٍ التسجيل…') : r.state === 'paused' ? tt('En pause', 'متوقف مؤقتًا') : r.state === 'saving' ? tt('Finalisation…', 'جارٍ الإنهاء…') : tt('Terminé', 'انتهى')) + '</div>';
    if (r.state === 'done') {
      h += '<div class="savebox"><label for="rTitle">' + tt('Titre', 'العنوان') + '</label><input type="text" id="rTitle" maxlength="120" value="' + esc(r.title) + '">' +
        '<button class="nfold" data-act="rFolder" style="margin-top:12px">📁 ' + esc(pathOf(r.folder).map(function (x) { return x.name; }).join(' › ')) + ' <small>· ' + tt('changer', 'تغيير') + '</small></button>' +
        '<div class="btns"><button class="b dng" data-act="rAskDiscard">' + tt('Jeter', 'حذف التسجيل') + '</button><button class="b pr" data-act="rSave">' + tt('Enregistrer', 'حفظ') + '</button></div></div>';
    } else if (r.state !== 'saving') {
      h += '<div class="actl">' +
        (r.state === 'idle' ? '<button class="pbig rec" data-act="rStart" aria-label="' + esc(tt('Enregistrer', 'تسجيل')) + '">●</button>' :
          '<button class="pside" data-act="rStop" aria-label="' + esc(tt('Terminer', 'إنهاء')) + '">■<small>' + tt('Terminer', 'إنهاء') + '</small></button>' +
          (r.state === 'rec' ? '<button class="pbig" data-act="rPause" aria-label="Pause">❚❚</button>' : '<button class="pbig rec" data-act="rResume" aria-label="' + esc(tt('Reprendre', 'متابعة')) + '">●</button>') +
          '<span class="pside"></span>') + '</div>' +
        (r.state !== 'idle' ? '<p class="hint">' + tt('Gardez l\'écran allumé pendant l\'enregistrement.', 'أبقي الشاشة مضاءة أثناء التسجيل.') + '</p>' : '');
    }
    $('rec').innerHTML = h + '</div>';
  }
  function recTick() {
    if (!REC) return;
    var t = $('rTime'); if (t) t.textContent = fmtDur(recElapsed());
    if (REC.an && REC.state === 'rec') {
      var a = new Uint8Array(REC.an.fftSize); REC.an.getByteTimeDomainData(a);
      var mx = 0; for (var i = 0; i < a.length; i++) mx = Math.max(mx, Math.abs(a[i] - 128));
      var lv = Math.min(1, mx / 64);
      ['wvL', 'wvR'].forEach(function (id) { var w = $(id); if (!w) return; Array.prototype.forEach.call(w.children, function (b, j) { b.style.height = (6 + lv * (18 + 30 * Math.abs(Math.sin(j * 1.7 + Date.now() / 160)))) + 'px'; }); });
    }
  }
  function startRec() {
    var r = REC;
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (st) {
      if (REC !== r) { st.getTracks().forEach(function (t) { t.stop(); }); return; }
      var mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].filter(function (m) { return MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m); })[0] || '';
      var mr = new MediaRecorder(st, mime ? { mimeType: mime, audioBitsPerSecond: 48000 } : undefined);
      r.stream = st; r.mr = mr; r.mime = mr.mimeType || mime || 'audio/webm';
      mr.ondataavailable = function (e) { if (e.data && e.data.size) r.chunks.push(e.data); };
      mr.onstop = function () {
        r.blob = new Blob(r.chunks, { type: r.mime.split(';')[0] });
        r.state = 'done';
        if (r.autosave) saveRec(r); else if (REC === r) drawRec();
      };
      try { var AC = window.AudioContext || window.webkitAudioContext; r.ac = new AC(); var src = r.ac.createMediaStreamSource(st); r.an = r.ac.createAnalyser(); r.an.fftSize = 512; src.connect(r.an); } catch (e) { }
      if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { r.lock = l; }).catch(function () { });
      mr.start(1000); r.t0 = Date.now(); r.state = 'rec';
      r.timer = setInterval(recTick, 120);
      drawRec();
    }).catch(function () {
      toast(tt('Micro refusé : autorisez le micro pour ce site dans Chrome', 'تم رفض الميكروفون: اسمحي به لهذا الموقع في Chrome'));
    });
  }
  function stopRec(r) {
    if (!r || !r.mr || (r.state !== 'rec' && r.state !== 'paused')) return false;
    if (r.state === 'rec') r.acc += Date.now() - r.t0;
    r.state = 'saving';
    clearInterval(r.timer);
    try { r.mr.stop(); } catch (e) { }
    if (r.stream) r.stream.getTracks().forEach(function (t) { t.stop(); });
    if (r.ac) { try { r.ac.close(); } catch (e) { } }
    if (r.lock) { try { r.lock.release(); } catch (e) { } }
    return true;
  }
  function saveRec(r) {
    if (!r.blob || !r.blob.size) { toast(tt('Enregistrement vide', 'التسجيل فارغ')); return Promise.resolve(); }
    var ext = /mp4/.test(r.mime) ? 'm4a' : /ogg/.test(r.mime) ? 'ogg' : 'webm';
    var it = { id: uid(), kind: 'audio', title: (r.title || '').trim().slice(0, 120) || tt('Note vocale', 'ملاحظة صوتية'), name: 'note-vocale-' + new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-') + '.' + ext,
      type: r.blob.type, size: r.blob.size, dur: Math.round(r.acc / 1000), folder: r.folder, fav: false, subj: '', at: Date.now() };
    SET.last = r.folder; saveSet();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () { });
    return putItem(it, r.blob, null).then(refresh).then(function () { toast(tt('Note vocale enregistrée ✓', 'تم حفظ الملاحظة الصوتية ✓')); })
      .catch(function () { toast(tt('Erreur d\'enregistrement : espace insuffisant ?', 'خطأ في الحفظ: ربما المساحة غير كافية؟')); });
  }
  /* fermer l'enregistreur (bouton retour) : on ne perd jamais un enregistrement, il est sauvegardé */
  function closeRecorder() {
    var r = REC; REC = null; $('viewer').innerHTML = '';
    if (!r) return render();
    if (r.discard) { render(); return; }
    if (r.state === 'rec' || r.state === 'paused') { r.autosave = true; stopRec(r); return; }
    if (r.state === 'saving') { r.autosave = true; return; }
    if (r.state === 'done') { saveRec(r); return; }
    render();
  }

  /* ---------- notes vocales : écouter (comme la maquette) ---------- */
  var AUD = null;
  function openAudio(it) {
    markOpened(it);
    var isV = it.kind === 'video';
    AUD = { it: it, el: null, url: null, rate: 1, dur: it.dur || 0, video: isV };
    $('viewer').innerHTML = '<div class="vw aud" id="aud"></div>';
    pushLayer(closeAudio);
    var bars = ''; for (var i = 0; i < 9; i++) bars += '<i></i>';
    $('aud').innerHTML = '<div class="bar"><button class="ib" data-act="vclose" aria-label="' + esc(tt('Retour', 'رجوع')) + '"><svg class="flip" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>' +
      '<div class="t" id="vtitle">' + esc(it.title) + '</div>' +
      '<button class="ib" data-act="download" data-id="' + it.id + '" aria-label="' + esc(tt('Télécharger', 'تنزيل')) + '">⬇</button>' +
      '<button class="ib" data-act="menu" data-id="' + it.id + '" aria-label="' + esc(tt('Options', 'خيارات')) + '">⋮</button></div>' +
      '<div class="body abody">' + (isV ? '<div class="vbox"><video id="vid" playsinline preload="metadata" data-act="aPlay"></video><button class="fsb" data-act="vFull" aria-label="' + esc(tt('Plein écran', 'ملء الشاشة')) + '">⛶</button></div>' :
        '<div class="mic" id="aMic"><div class="wv l">' + bars + '</div><span class="mi">' + MIC + '</span><div class="wv r">' + bars + '</div></div>') +
      '<h2 class="atitle" id="aTitle">' + esc(it.title) + '</h2><div class="adur" id="aDur">' + (it.dur ? fmtDur(it.dur) : '') + '</div>' +
      '<input type="range" id="aSeek" min="0" max="1000" value="0" aria-label="' + esc(tt('Position', 'الموضع')) + '">' +
      '<div class="atimes"><span id="aCur">0:00</span><span id="aTot">' + (it.dur ? fmtDur(it.dur) : '--:--') + '</span></div>' +
      '<div class="actl"><button class="pside" data-act="aSkip" data-s="-15" aria-label="-15 s"><span class="sk">↺<b>15</b></span></button>' +
      '<button class="pbig" data-act="aPlay" id="aPlay" aria-label="Lecture">▶</button>' +
      '<button class="pside" data-act="aSkip" data-s="15" aria-label="+15 s"><span class="sk">↻<b>15</b></span></button></div>' +
      '<button class="speed" data-act="aRate" id="aRate">1×</button>' +
      '<div id="aMemo"></div></div>';
    drawMemo();
    getBlob('blobs', it.id).then(function (b) {
      if (!AUD || AUD.it !== it) return;
      if (!b) throw new Error('missing');
      var a = isV ? $('vid') : new Audio(); AUD.el = a; AUD.url = URL.createObjectURL(b); a.preload = 'metadata'; a.src = AUD.url;
      var fixing = false;
      a.addEventListener('loadedmetadata', function () {
        /* les fichiers enregistrés dans Chrome n'indiquent pas leur durée : petite astuce pour la trouver */
        if (!isFinite(a.duration)) { fixing = true; a.currentTime = 1e7; }
        else startPos();
      });
      a.addEventListener('durationchange', function () { if (fixing && isFinite(a.duration)) { fixing = false; a.currentTime = 0; startPos(); } });
      a.addEventListener('timeupdate', function () { if (!fixing) audUi(); });
      a.addEventListener('play', audUi); a.addEventListener('pause', audUi);
      a.addEventListener('ended', function () { audUi(); });
      function startPos() {
        var d = audDur(); if (d && (!it.dur || Math.abs(d - it.dur) > 1)) { AUD.dur = d; }
        if (it.pos > 5 && it.pos < d - 5) { a.currentTime = it.pos; toast(tt('Reprise à ', 'متابعة من ') + fmtDur(it.pos)); }
        audUi();
      }
      if ('mediaSession' in navigator) {
        try {
          navigator.mediaSession.metadata = new MediaMetadata({ title: it.title, artist: tt('Ma Bibliothèque', 'مكتبتي') });
          navigator.mediaSession.setActionHandler('seekbackward', function () { audSkip(-15); });
          navigator.mediaSession.setActionHandler('seekforward', function () { audSkip(15); });
        } catch (e) { }
      }
    }).catch(function () { toast(tt('Fichier introuvable', 'الملف غير موجود')); });
  }
  document.addEventListener('fullscreenchange', function () { var v = $('vid'); if (v) v.controls = !!document.fullscreenElement; });
  /* vidéo YouTube dans l'application (lecteur intégré « sans cookies ») ; si la vidéo refuse, bouton pour l'ouvrir dans YouTube */
  function openYt(it) {
    markOpened(it);
    AUD = { it: it, el: null, url: null, rate: 1, dur: 0, yt: true };
    $('viewer').innerHTML = '<div class="vw aud" id="aud"></div>';
    pushLayer(closeAudio);
    $('aud').innerHTML = '<div class="bar"><button class="ib" data-act="vclose" aria-label="' + esc(tt('Retour', 'رجوع')) + '"><svg class="flip" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>' +
      '<div class="t" id="vtitle">' + esc(it.title) + '</div>' +
      '<button class="ib" data-act="menu" data-id="' + it.id + '" aria-label="' + esc(tt('Options', 'خيارات')) + '">⋮</button></div>' +
      '<div class="body abody"><div class="vbox yt"><iframe src="https://www.youtube-nocookie.com/embed/' + ytId(it.url) + '?rel=0&playsinline=1" title="' + esc(it.title) + '" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>' +
      '<h2 class="atitle" id="aTitle">' + esc(it.title) + '</h2><div class="adur">' + esc(hostOf(it.url)) + '</div>' +
      '<button class="speed" data-act="ytExt" data-id="' + it.id + '" style="margin-top:14px">▶ ' + tt('Ouvrir dans YouTube', 'فتح في يوتيوب') + '</button>' +
      '<p class="hint">' + tt('Sans Internet, la vidéo ne peut pas être lue.', 'بدون إنترنت لا يمكن تشغيل الفيديو.') + '</p>' +
      '<div id="aMemo"></div></div>';
    drawMemo();
  }
  function audDur() { var a = AUD && AUD.el; return a && isFinite(a.duration) && a.duration > 0 ? a.duration : (AUD ? AUD.dur : 0); }
  function audUi() {
    var A = AUD; if (!A || !A.el) return;
    var a = A.el, d = audDur(), c = a.currentTime || 0;
    if ($('aCur')) $('aCur').textContent = fmtDur(c);
    if ($('aTot') && d) $('aTot').textContent = fmtDur(d);
    if ($('aDur') && d) $('aDur').textContent = fmtDur(d);
    if ($('aSeek') && !A.dragging) { $('aSeek').value = d ? Math.round(c / d * 1000) : 0; $('aSeek').style.setProperty('--p', (d ? c / d * 100 : 0) + '%'); }
    if ($('aPlay')) { $('aPlay').textContent = a.paused ? '▶' : '❚❚'; $('aPlay').style.paddingLeft = a.paused ? '6px' : '0'; }
    if ($('aMic')) $('aMic').classList.toggle('live', !a.paused);
    if ($('vid')) $('vid').parentNode.classList.toggle('paused', a.paused);
  }
  function audSkip(s) { var a = AUD && AUD.el; if (!a) return; a.currentTime = Math.max(0, Math.min(audDur() || 1e9, a.currentTime + s)); audUi(); }
  function drawMemo() {
    var A = AUD, el = $('aMemo'); if (!A || !el) return;
    var it = find(A.it.id) || A.it;
    el.innerHTML = it.memo ? '<div class="memo" data-act="aMemoEdit"><b>📝 ' + tt('Ma note', 'ملاحظتي') + '</b><div>' + esc(it.memo).replace(/\n/g, '<br>') + '</div></div>' :
      '<button class="addmemo" data-act="aMemoEdit">📝 ' + tt('Ajouter une note', 'إضافة ملاحظة') + '</button>';
  }
  function memoSheet() {
    var it = AUD && (find(AUD.it.id) || AUD.it); if (!it) return;
    sheet('<h2>📝 ' + (AUD.video || AUD.yt ? tt('Ma note sur cette vidéo', 'ملاحظتي على هذا الفيديو') : tt('Ma note sur cet audio', 'ملاحظتي على هذا التسجيل')) + '</h2><textarea id="mTxt" rows="6" style="width:100%;border:1px solid #F1CFDC;border-radius:12px;padding:10px 12px;font-size:14px;outline:none;resize:vertical">' + esc(it.memo || '') + '</textarea>' +
      (AUD.el ? '<button class="b sec" data-act="mTime" style="margin-top:8px;min-width:0;flex:none;padding:8px 12px">⏱ ' + tt('Insérer le moment actuel', 'إدراج الوقت الحالي') + ' (' + fmtDur(AUD.el.currentTime) + ')</button>' : '') +
      '<div class="btns"><button class="b sec" data-act="close">' + tt('Annuler', 'إلغاء') + '</button><button class="b pr" data-act="mSave" data-id="' + it.id + '">' + tt('Enregistrer', 'حفظ') + '</button></div>');
  }
  function closeAudio() {
    var A = AUD; AUD = null; if (!A) return;
    if (A.el) {
      var pos = A.el.currentTime || 0, d = audDur(), fresh = find(A.it.id), ex = {};
      try { A.el.pause(); } catch (e) { }
      if (fresh) {
        if (Math.abs((fresh.pos || 0) - pos) > 2) ex.pos = pos > d - 5 ? 0 : Math.round(pos);
        if (d && (!fresh.dur || Math.abs(fresh.dur - d) > 1)) ex.dur = Math.round(d);
        if (Object.keys(ex).length) markOpened(fresh, ex);
      }
    }
    if (A.url) URL.revokeObjectURL(A.url);
    $('viewer').innerHTML = '';
    render();
  }

  /* ---------- sauvegarde et restauration ----------
     Format : un fichier .zip (sans compression) contenant
       bibliotheque.json  {app:'ma-bibliotheque', v:1, date, folders:[…], items:[…]}
       fichiers/<id>      le fichier de chaque élément (PDF, image, audio, vidéo…)
       dossiers/<id>.jpg  l'image personnalisée d'un dossier
     Restaurer AJOUTE ce qui manque : rien n'est supprimé ni remplacé. Les dossiers de même nom au même endroit sont fusionnés. */
  var ITEM_FIELDS = ['id', 'kind', 'title', 'name', 'type', 'size', 'folder', 'fav', 'subj', 'at', 'op', 'pg', 'dur', 'pos', 'memo', 'text', 'checks', 'color', 'up', 'url', 'imgs'];
  var FOLDER_FIELDS = ['id', 'parent', 'name', 'emoji', 'color', 'img', 'sys', 'order', 'at'];
  function pick(o, fields) { var n = {}; fields.forEach(function (k) { if (o[k] !== undefined) n[k] = o[k]; }); return n; }
  var CRCT = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crcBlob(b) {
    var CH = 4 * 1048576, c = 0xFFFFFFFF, o = 0;
    function step() {
      if (o >= b.size) return Promise.resolve((c ^ 0xFFFFFFFF) >>> 0);
      return b.slice(o, o + CH).arrayBuffer().then(function (buf) {
        var u = new Uint8Array(buf); for (var i = 0; i < u.length; i++) c = CRCT[(c ^ u[i]) & 255] ^ (c >>> 8);
        o += CH; return step();
      });
    }
    return step();
  }
  function u8(n) { var b = new Uint8Array(n); return { b: b, v: new DataView(b.buffer) }; }
  function dosTime(d) { return { t: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), d: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() }; }
  /* fabrique un zip à partir de [{name, blob}] ; onProg(0..1) */
  function makeZip(entries, onProg) {
    var enc = new TextEncoder(), parts = [], cd = [], off = 0, tot = 0, done = 0, dt = dosTime(new Date());
    entries.forEach(function (e) { tot += e.blob.size; });
    var chain = Promise.resolve();
    entries.forEach(function (e) {
      chain = chain.then(function () { return crcBlob(e.blob); }).then(function (crc) {
        var nm = enc.encode(e.name), sz = e.blob.size;
        var L = u8(30 + nm.length), v = L.v;
        v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); v.setUint16(8, 0, true);
        v.setUint16(10, dt.t, true); v.setUint16(12, dt.d, true); v.setUint32(14, crc, true); v.setUint32(18, sz, true); v.setUint32(22, sz, true);
        v.setUint16(26, nm.length, true); v.setUint16(28, 0, true); L.b.set(nm, 30);
        var C = u8(46 + nm.length), w = C.v;
        w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true); w.setUint16(6, 20, true); w.setUint16(8, 0x0800, true); w.setUint16(10, 0, true);
        w.setUint16(12, dt.t, true); w.setUint16(14, dt.d, true); w.setUint32(16, crc, true); w.setUint32(20, sz, true); w.setUint32(24, sz, true);
        w.setUint16(28, nm.length, true); w.setUint32(42, off, true); C.b.set(nm, 46);
        parts.push(L.b, e.blob); cd.push(C.b); off += L.b.length + sz;
        done += sz; if (onProg) onProg(tot ? done / tot : 1);
      });
    });
    return chain.then(function () {
      var cdSize = 0; cd.forEach(function (c) { cdSize += c.length; });
      var E = u8(22), v = E.v;
      v.setUint32(0, 0x06054b50, true); v.setUint16(8, cd.length, true); v.setUint16(10, cd.length, true); v.setUint32(12, cdSize, true); v.setUint32(16, off, true);
      return new Blob(parts.concat(cd, [E.b]), { type: 'application/zip' });
    });
  }
  /* lit un zip (non compressé) : renvoie {name: Blob} */
  function readZip(file) {
    var tail = Math.min(file.size, 65557);
    return file.slice(file.size - tail).arrayBuffer().then(function (buf) {
      var v = new DataView(buf), p = -1;
      for (var i = buf.byteLength - 22; i >= 0; i--) if (v.getUint32(i, true) === 0x06054b50) { p = i; break; }
      if (p < 0) throw new Error('zip');
      var n = v.getUint16(p + 10, true), cdSize = v.getUint32(p + 12, true), cdOff = v.getUint32(p + 16, true);
      return file.slice(cdOff, cdOff + cdSize).arrayBuffer().then(function (cb) {
        var w = new DataView(cb), q = 0, dec = new TextDecoder(), list = [];
        for (var k = 0; k < n; k++) {
          if (w.getUint32(q, true) !== 0x02014b50) throw new Error('zip');
          var meth = w.getUint16(q + 10, true), csz = w.getUint32(q + 20, true), nl = w.getUint16(q + 28, true), xl = w.getUint16(q + 30, true), cl = w.getUint16(q + 32, true), lo = w.getUint32(q + 42, true);
          list.push({ name: dec.decode(new Uint8Array(cb, q + 46, nl)), meth: meth, size: csz, lo: lo });
          q += 46 + nl + xl + cl;
        }
        var out = {};
        return Promise.all(list.map(function (e) {
          return file.slice(e.lo, e.lo + 30).arrayBuffer().then(function (hb) {
            var h = new DataView(hb), st = e.lo + 30 + h.getUint16(26, true) + h.getUint16(28, true);
            if (e.meth !== 0) throw new Error('zip-method');
            out[e.name] = file.slice(st, st + e.size);
          });
        })).then(function () { return out; });
      });
    });
  }
  function progSheet(title) {
    sheet('<h2>' + title + '</h2><div class="store"><div class="bar"><i id="bkBar" style="width:2%"></i></div></div><p id="bkTxt" style="font-size:12.5px;color:var(--muted)">' + tt('Ne fermez pas l\'application…', 'لا تغلقي التطبيق…') + '</p>');
  }
  function setProg(f, txt) { var b = $('bkBar'); if (b) b.style.width = Math.max(2, Math.round(f * 100)) + '%'; if (txt && $('bkTxt')) $('bkTxt').textContent = txt; }

  var BK = null; // sauvegarde prête {blob, name, full}
  function backupSheet() {
    var tot = 0; ITEMS.forEach(function (it) { tot += it.size || 0; });
    sheet('<h2>💾 ' + tt('Sauvegarder ma bibliothèque', 'حفظ نسخة من مكتبتي') + '</h2>' +
      '<p style="font-size:13px">' + tt('Crée un seul fichier (.zip) avec vos dossiers, notes, liens et fichiers. Gardez-le hors du téléphone (Google Drive, ordinateur…).', 'يُنشئ ملفًا واحدًا (.zip) فيه مجلداتك وملاحظاتك وروابطك وملفاتك. احفظيه خارج الهاتف (Google Drive، كمبيوتر…).') + '</p>' +
      '<label>' + tt('Que sauvegarder ?', 'ماذا أحفظ؟') + '</label><select id="bkScope" style="width:100%;border:1px solid #F1CFDC;border-radius:12px;padding:10px 12px;font-size:14px;background:#fff">' +
      '<option value="">' + esc(tt('Toute la bibliothèque', 'كل المكتبة') + ' — ' + nItems(ITEMS.length) + ' · ' + fmtSize(tot)) + '</option>' +
      subjectsList().map(function (f) { var l = itemsDeep(f.id), s = 0; l.forEach(function (x) { s += x.size || 0; }); return l.length ? '<option value="' + f.id + '">' + esc(f.name + ' — ' + nItems(l.length) + ' · ' + fmtSize(s)) + '</option>' : ''; }).join('') + '</select>' +
      (tot > 3.5 * 1073741824 ? '<div class="warn">⚠️ ' + tt('Plus de 3,5 Go : sauvegardez matière par matière.', 'أكثر من 3,5 ج.ب: احفظي كل مادة على حدة.') + '</div>' : '') +
      '<div class="btns"><button class="b sec" data-act="close">' + tt('Annuler', 'إلغاء') + '</button><button class="b pr" data-act="bkGo">' + tt('Créer la sauvegarde', 'إنشاء النسخة') + '</button></div>');
  }
  function doBackup(scope) {
    var fs = scope ? FOLDERS.filter(function (f) { return subtree(scope)[f.id]; }) : FOLDERS.slice();
    var its = scope ? itemsDeep(scope) : ITEMS.slice();
    var size = 0; its.forEach(function (it) { size += it.size || 0; });
    if (size > 3.9 * 1073741824) { toast(tt('Trop gros (plus de 4 Go) : choisissez une matière', 'كبير جدًا (أكثر من 4 ج.ب): اختاري مادة واحدة')); return; }
    progSheet(tt('Préparation de la sauvegarde…', 'جارٍ تحضير النسخة…'));
    var entries = [], miss = 0;
    var meta = { app: 'ma-bibliotheque', v: 1, date: Date.now(), folders: fs.map(function (f) { return pick(f, FOLDER_FIELDS); }), items: its.map(function (it) { return pick(it, ITEM_FIELDS); }) };
    entries.push({ name: 'bibliotheque.json', blob: new Blob([JSON.stringify(meta)], { type: 'application/json' }) });
    var reads = its.filter(function (it) { return !isDoc(it); }).map(function (it) {
      return getBlob('blobs', it.id).then(function (b) { if (b) entries.push({ name: 'fichiers/' + it.id, blob: b }); else miss++; });
    }).concat([].concat.apply([], its.map(function (it) {
      return noteImgs(it).map(function (k) { return getBlob('blobs', k).then(function (b) { if (b) entries.push({ name: 'fichiers/' + k, blob: b }); }); });
    }))).concat(fs.filter(function (f) { return f.img; }).map(function (f) {
      return getBlob('thumbs', 'f_' + f.id).then(function (b) { if (b) entries.push({ name: 'dossiers/' + f.id + '.jpg', blob: b }); });
    }));
    Promise.all(reads).then(function () {
      return makeZip(entries, function (f) { setProg(f, Math.round(f * 100) + ' %'); });
    }).then(function (zip) {
      var d = new Date(), stamp = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
      var nm = 'ma-bibliotheque-' + stamp + (scope ? '-' + FMAP[scope].name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-') : '') + '.zip';
      BK = { blob: zip, name: nm, full: !scope };
      sheet('<h2>✅ ' + tt('Sauvegarde prête', 'النسخة جاهزة') + '</h2><p><b>' + esc(nm) + '</b><br>' + esc(fmtSize(zip.size)) + (miss ? ' · ' + tt(miss + ' fichier(s) manquant(s)', miss + ' ملف ناقص') : '') + '</p>' +
        '<p style="font-size:12.5px;color:var(--muted)">' + tt('« Télécharger » l\'enregistre dans Téléchargements du téléphone ; ensuite, mettez-le dans Google Drive.', '«تنزيل» يحفظه في مجلد التنزيلات بالهاتف، ثم ضعيه في Google Drive.') + '</p>' +
        '<div class="btns"><button class="b pr full" data-act="bkDl">⬇️ ' + tt('Télécharger', 'تنزيل') + '</button>' +
        '<button class="b sec full" data-act="bkShare">↗️ ' + tt('Partager (Drive, e-mail…)', 'مشاركة (درايف، بريد…)') + '</button></div>');
    }).catch(function () { closeSheet(); toast(tt('Erreur pendant la sauvegarde (espace insuffisant ?)', 'خطأ أثناء الحفظ (ربما المساحة غير كافية؟)')); });
  }
  function bkDone() { if (BK && BK.full) { SET.lastBackup = Date.now(); saveSet(); } }
  function bkDownload() {
    if (!BK) return;
    var url = URL.createObjectURL(BK.blob), a = document.createElement('a');
    a.href = url; a.download = BK.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 120000);
    bkDone(); toast(tt('Téléchargement lancé ✓', 'بدأ التنزيل ✓'));
  }
  function bkShare() {
    if (!BK) return;
    var f; try { f = new File([BK.blob], BK.name, { type: 'application/zip' }); } catch (e) { }
    if (f && navigator.canShare && navigator.share && navigator.canShare({ files: [f] })) {
      navigator.share({ files: [f], title: BK.name }).then(function () { bkDone(); }).catch(function () { });
    } else toast(tt('Partage impossible pour ce fichier : utilisez « Télécharger »', 'المشاركة غير ممكنة لهذا الملف: استعملي «تنزيل»'));
  }

  var RS = null; // restauration en attente {zip, meta}
  function restoreFile(file) {
    progSheet(tt('Lecture de la sauvegarde…', 'جارٍ قراءة النسخة…'));
    readZip(file).then(function (zip) {
      var j = zip['bibliotheque.json']; if (!j) throw new Error('json');
      return j.text().then(function (t) {
        var meta = JSON.parse(t);
        if (!meta || meta.app !== 'ma-bibliotheque' || !Array.isArray(meta.items) || !Array.isArray(meta.folders)) throw new Error('json');
        RS = { zip: zip, meta: meta };
        var have = {}; ITEMS.forEach(function (it) { have[it.id] = 1; });
        var nNew = meta.items.filter(function (it) { return it && it.id && !have[it.id]; }).length;
        sheet('<h2>📥 ' + tt('Restaurer cette sauvegarde ?', 'استرجاع هذه النسخة؟') + '</h2>' +
          '<p>' + tt('Sauvegarde du ', 'نسخة بتاريخ ') + '<b>' + esc(fmtDate(meta.date)) + '</b> : ' + nFolders(meta.folders.length) + ' · ' + nItems(meta.items.length) + '</p>' +
          '<p><b>' + nItems(nNew) + '</b> ' + tt('seront ajoutés', 'ستُضاف') + (meta.items.length - nNew ? ' · ' + (meta.items.length - nNew) + ' ' + tt('déjà présents (ignorés)', 'موجودة أصلًا (لن تتكرر)') : '') + '.</p>' +
          '<p style="font-size:12.5px;color:var(--muted)">🔒 ' + tt('Rien n\'est supprimé ni remplacé dans votre bibliothèque actuelle.', 'لن يُحذف أو يُستبدل أي شيء في مكتبتك الحالية.') + '</p>' +
          '<div class="btns"><button class="b sec" data-act="close">' + tt('Annuler', 'إلغاء') + '</button><button class="b pr" data-act="rsGo"' + (nNew ? '' : ' disabled style="opacity:.5"') + '>' + tt('Restaurer', 'استرجاع') + '</button></div>');
      });
    }).catch(function () { closeSheet(); toast(tt('Ce fichier n\'est pas une sauvegarde de Ma Bibliothèque', 'هذا الملف ليس نسخة من مكتبتي')); });
  }
  function doRestore() {
    var R = RS; if (!R) return;
    var meta = R.meta, zip = R.zip, map = {}, newF = [], fthumbs = [];
    /* dossiers : du haut vers le bas, fusion avec un dossier de même nom au même endroit */
    var byId = {}; meta.folders.forEach(function (f) { if (f && f.id) byId[f.id] = f; });
    function dep(f) { var d = 0, x = f; while (x && x.parent && byId[x.parent] && d < 50) { x = byId[x.parent]; d++; } return d; }
    var all = FOLDERS.slice();
    meta.folders.filter(function (f) { return f && f.id && typeof f.name === 'string'; }).sort(function (a, b) { return dep(a) - dep(b); }).forEach(function (f0) {
      var f = pick(f0, FOLDER_FIELDS), par = f.parent ? (map[f.parent] || (FMAP[f.parent] ? f.parent : null)) : null;
      if (f.parent && !par) par = null;
      if (FMAP[f.id]) { map[f.id] = f.id; return; }
      var same = null; all.forEach(function (x) { if (!same && (x.parent || null) === par && x.name.toLowerCase() === f.name.toLowerCase() && (x.sys || '') === (f.sys || '')) same = x; });
      if (same) { map[f.id] = same.id; return; }
      f.parent = par; map[f.id] = f.id; f.img = f.img && zip['dossiers/' + f.id + '.jpg'] ? 1 : 0;
      if (f.img) fthumbs.push(f.id);
      newF.push(f); all.push(f);
    });
    var have = {}; ITEMS.forEach(function (it) { have[it.id] = 1; });
    var its = meta.items.filter(function (it) { return it && it.id && !have[it.id] && map[it.folder]; });
    progSheet(tt('Restauration…', 'جارٍ الاسترجاع…'));
    var n = 0, fail = 0;
    var chain = (newF.length ? putRecs('folders', newF) : Promise.resolve()).then(function () {
      return Promise.all(fthumbs.map(function (id) { return putThumb('f_' + id, zip['dossiers/' + id + '.jpg']); }));
    });
    its.forEach(function (it0) {
      chain = chain.then(function () {
        var it = pick(it0, ITEM_FIELDS); it.folder = map[it.folder];
        var b = zip['fichiers/' + it.id];
        if (!isDoc(it) && !b) { fail++; return; }
        /* le fichier est recopié dans la base du téléphone */
        if (it.kind === 'note') { it.imgs = noteImgs(it).filter(function (k) { return /^ni_[a-z0-9]+$/.test(k) && zip['fichiers/' + k]; }); if (!it.imgs.length) delete it.imgs; } else delete it.imgs;
        var p = putItem(it, b ? new Blob([b], { type: it.type || '' }) : null, null).then(function () {
          var ks = it.imgs || []; if (!ks.length) return;
          return tx(['blobs'], 'readwrite', function (t) { ks.forEach(function (k) { t.objectStore('blobs').put(new Blob([zip['fichiers/' + k]], { type: 'image/jpeg' }), k); }); });
        });
        return p.then(function () { n++; setProg(n / its.length, n + ' / ' + its.length); }).catch(function () { fail++; });
      });
    });
    chain.then(function () { RS = null; closeSheet(); return refresh(); }).then(function () {
      toast(tt(n + ' élément(s) restauré(s) ✓', 'تم استرجاع ' + n + ' عنصر ✓') + (fail ? ' · ' + tt(fail + ' en échec', fail + ' تعذّر') : ''));
    }).catch(function () { closeSheet(); toast(tt('Erreur pendant la restauration (espace insuffisant ?)', 'خطأ أثناء الاسترجاع (ربما المساحة غير كافية؟)')); });
  }

  /* ---------- menu d'un fichier ---------- */
  function menuSheet(id) {
    var it = find(id); if (!it) return;
    var p = pathOf(it.folder).map(function (x) { return x.name; }).join(' › ');
    sheet('<h2>' + kindEmoji(it.kind) + ' ' + esc(it.title) + '</h2>' +
      '<p style="font-size:12px;color:var(--muted);word-break:break-all">' + esc(p) + '<br>' + (it.kind === 'link' ? esc(it.url) : it.kind === 'note' ? esc(fmtDate(it.up || it.at)) : esc(it.name) + ' · ' + esc(fmtSize(it.size)) + ' · ' + esc(fmtDate(it.at))) + '</p><div class="opts">' +
      '<button class="opt" data-act="favT" data-id="' + id + '"><span class="e">' + (it.fav ? '☆' : '⭐') + '</span><span>' + (it.fav ? tt('Retirer des favoris', 'إزالة من المفضلة') : tt('Ajouter aux favoris', 'إضافة إلى المفضلة')) + '</span></button>' +
      (isDoc(it) ? '<button class="opt" data-act="edit" data-id="' + id + '"><span class="e">✏️</span><span>' + tt('Modifier', 'تعديل') + '</span></button>' :
        '<button class="opt" data-act="rename" data-id="' + id + '"><span class="e">✏️</span><span>' + tt('Renommer', 'إعادة التسمية') + '</span></button>') +
      '<button class="opt" data-act="iMove" data-id="' + id + '"><span class="e">↪️</span><span>' + tt('Déplacer', 'نقل') + '<small>' + tt('Astuce : appui long sur le fichier', 'نصيحة: ضغطة مطوّلة على الملف') + '</small></span></button>' +
      '<button class="opt" data-act="share" data-id="' + id + '"><span class="e">↗️</span><span>' + tt('Partager / Ouvrir avec…', 'مشاركة / فتح بـ…') + '</span></button>' +
      (isDoc(it) ? '' : '<button class="opt" data-act="download" data-id="' + id + '"><span class="e">⬇️</span><span>' + tt('Télécharger', 'تنزيل') + '</span></button>') +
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
    sheet('<h2>' + (it.kind === 'note' ? tt('Supprimer cette note ?', 'حذف هذه الملاحظة؟') : it.kind === 'link' ? tt('Supprimer ce lien ?', 'حذف هذا الرابط؟') : tt('Supprimer ce fichier ?', 'حذف هذا الملف؟')) + '</h2><p><b>' + esc(it.title) + '</b>' + (it.size ? ' (' + esc(fmtSize(it.size)) + ')' : '') + '</p>' +
      '<p style="font-size:12.5px;color:var(--muted)">' + tt('Vous pourrez annuler pendant quelques secondes juste après.', 'يمكنك التراجع خلال ثوانٍ بعد الحذف.') + '</p>' +
      '<div class="btns"><button class="b sec" data-act="close">' + tt('Garder', 'إبقاء') + '</button><button class="b dng" data-act="doDel" data-id="' + id + '">' + tt('Supprimer', 'حذف') + '</button></div>');
  }
  function doDel(id) {
    var it = find(id); if (!it) return;
    closeSheet();
    if (VIEW && VIEW.it.id === id) { SKIPPOP++; LAYERS.pop(); closeViewer(); try { history.back(); } catch (e) { SKIPPOP--; } }
    if (AUD && AUD.it.id === id) { SKIPPOP++; LAYERS.pop(); closeAudio(); try { history.back(); } catch (e) { SKIPPOP--; } }
    if (NE && NE.id === id) { NE.deleted = true; SKIPPOP++; LAYERS.pop(); closeNote(); try { history.back(); } catch (e) { SKIPPOP--; } }
    var nk = noteImgs(it), nb = {};
    Promise.all([getBlob('blobs', id), getBlob('thumbs', id)].concat(nk.map(function (k) { return getBlob('blobs', k).then(function (b) { nb[k] = b; }); }))).then(function (r) {
      var keep = { it: it, blob: r[0], thumb: r[1] };
      return tx(['items', 'blobs', 'thumbs'], 'readwrite', function (t) { t.objectStore('items').delete(id); t.objectStore('blobs').delete(id); t.objectStore('thumbs').delete(id); nk.forEach(function (k) { t.objectStore('blobs').delete(k); }); }).then(function () {
        if (THUMBS[id]) { try { URL.revokeObjectURL(THUMBS[id]); } catch (e) { } }
        delete THUMBS[id];
        return refresh();
      }).then(function () {
        toast(tt('Supprimé', 'تم الحذف'), function () { putItem(keep.it, keep.blob, keep.thumb).then(function () { return nk.length ? tx(['blobs'], 'readwrite', function (t) { nk.forEach(function (k) { if (nb[k]) t.objectStore('blobs').put(nb[k], k); }); }) : null; }).then(refresh).then(function () { toast(tt('Restauré ✓', 'تمت الاستعادة ✓')); }); });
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
    if (isDoc(it)) {
      var txt = it.kind === 'link' ? it.url : [it.title, it.text || ''].concat((it.checks || []).map(function (c) { return (c.d ? '☑ ' : '☐ ') + c.t; })).join('\n');
      var nk = noteImgs(it);
      if (nk.length && navigator.share && navigator.canShare) {
        Promise.all(nk.map(function (k) { return getBlob('blobs', k); })).then(function (bs) {
          var fs = []; bs.forEach(function (b, i) { if (b) { try { fs.push(new File([b], (it.title || 'note').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 40) + '-' + (i + 1) + '.jpg', { type: b.type || 'image/jpeg' })); } catch (x) { } } });
          var data = { title: it.title, text: txt, files: fs };
          if (fs.length && navigator.canShare(data)) return navigator.share(data);
          return navigator.share({ title: it.title, text: txt });
        }).catch(function () { });
        return;
      }
      if (navigator.share) navigator.share(it.kind === 'link' ? { title: it.title, url: it.url } : { title: it.title, text: txt }).catch(function () { });
      else if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { toast(tt('Copié ✓', 'تم النسخ ✓')); });
      return;
    }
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
    if (it.kind === 'note') { openNote(id); return; }
    if (isAudio(it) || it.kind === 'video') { openAudio(it); return; }
    if (it.kind === 'link') { openLink(it); return; }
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
  /* ---------- PDF en haute qualité ----------
     Chaque page est dessinée à la taille réelle de l'écran (densité de pixels du téléphone × zoom).
     Le zoom à deux doigts est géré ici (et non par le navigateur, qui agrandissait une image floue) :
     pendant le geste on agrandit l'image actuelle, puis on redessine nette à la nouvelle taille.
     Les pages loin de l'écran sont libérées pour ne pas saturer la mémoire. */
  var PDF_MAXZ = 4, PDF_MAXPX = 12e6;
  function layoutPdf(goTo, after) {
    var v = VIEW, doc = v.doc, body = $('vbody');
    var avail = Math.max(200, body.clientWidth - 20) * v.zoom;
    v.avail = avail; v.rendered = {}; v.tok = (v.tok || 0) + 1;
    if (v.obs) v.obs.disconnect();
    /* on garde l'ancienne image de chaque page (étirée) jusqu'à ce que la nouvelle soit prête : pas d'écran blanc */
    var olds = {};
    body.querySelectorAll('.pg').forEach(function (el) { var c = el.querySelector('canvas'); if (c) olds[el.getAttribute('data-p')] = c; });
    doc.getPage(1).then(function (p1) {
      if (VIEW !== v) return;
      var vp1 = p1.getViewport({ scale: 1 }), ratio = vp1.height / vp1.width, h = '';
      for (var i = 1; i <= doc.numPages; i++) h += '<div class="pg" data-p="' + i + '" style="width:' + Math.round(avail) + 'px;height:' + Math.round(avail * ratio) + 'px"><span class="n">' + i + '</span></div>';
      body.innerHTML = '<div class="pages" id="vpages" style="' + (v.zoom > 1 ? 'align-items:flex-start;padding-inline:10px;width:max-content;min-width:100%' : '') + '">' + h + '</div>';
      Object.keys(olds).forEach(function (k) { var el = body.querySelector('.pg[data-p="' + k + '"]'); if (el) { olds[k].classList.add('old'); el.insertBefore(olds[k], el.firstChild); } });
      v.obs = new IntersectionObserver(function (ents) {
        ents.forEach(function (en) {
          var n = +en.target.getAttribute('data-p');
          if (en.isIntersecting) drawPage(v, n, en.target);
          else { v.rendered[n] = 0; en.target.querySelectorAll('canvas').forEach(function (c) { c.width = c.height = 0; c.remove(); }); }
        });
      }, { root: body, rootMargin: '700px 300px' });
      body.querySelectorAll('.pg').forEach(function (el) { v.obs.observe(el); });
      body.onscroll = function () { updatePgInd(v); };
      if (after) { after(); updatePgInd(v); }
      else if (goTo > 1) goPage(goTo); else updatePgInd(v);
    });
  }
  function drawPage(v, n, el) {
    if (v.rendered[n] || VIEW !== v) return;
    var tok = v.rendered[n] = ++v.tok, avail = v.avail;
    v.doc.getPage(n).then(function (pg) {
      if (VIEW !== v || v.rendered[n] !== tok) return;
      var vp0 = pg.getViewport({ scale: 1 }), dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 4);
      var sc = avail / vp0.width * dpr;
      if (vp0.width * vp0.height * sc * sc > PDF_MAXPX) sc = Math.sqrt(PDF_MAXPX / (vp0.width * vp0.height));
      var vp = pg.getViewport({ scale: sc });
      el.style.height = Math.round(avail * vp0.height / vp0.width) + 'px';
      var cv = document.createElement('canvas'); cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
      return pg.render({ canvasContext: cv.getContext('2d', { alpha: false }), viewport: vp }).promise.then(function () {
        if (VIEW !== v || v.rendered[n] !== tok) { cv.width = cv.height = 0; return; }
        el.querySelectorAll('canvas').forEach(function (c) { c.width = c.height = 0; c.remove(); });
        el.insertBefore(cv, el.firstChild);
      });
    }).catch(function () { if (v.rendered[n] === tok) v.rendered[n] = 0; });
  }
  /* zoom vers une valeur précise en gardant le même point du document sous les doigts (fx, fy = position dans l'écran) */
  function pdfZoomTo(z, fx, fy) {
    var v = VIEW, body = $('vbody'); if (!v || !v.doc || !body) return;
    z = Math.max(1, Math.min(PDF_MAXZ, Math.round(z * 100) / 100));
    if (Math.abs(z - v.zoom) < 0.02) return;
    if (fx == null) { fx = body.clientWidth / 2; fy = body.clientHeight / 2; }
    var cx = body.scrollLeft + fx, cy = body.scrollTop + fy, oldA = v.avail || 1;
    v.zoom = z;
    layoutPdf(0, function () { var r = v.avail / oldA; body.scrollLeft = cx * r - fx; body.scrollTop = cy * r - fy; });
  }
  var PINCH = null;
  function pinchDist(t) { var dx = t[0].clientX - t[1].clientX, dy = t[0].clientY - t[1].clientY; return Math.sqrt(dx * dx + dy * dy) || 1; }
  document.addEventListener('touchstart', function (ev) {
    var v = VIEW, body = $('vbody'), pages = $('vpages');
    if (!v || !v.doc || !body || !pages || ev.touches.length !== 2 || !body.contains(ev.target)) return;
    var r = body.getBoundingClientRect();
    var fx = (ev.touches[0].clientX + ev.touches[1].clientX) / 2 - r.left, fy = (ev.touches[0].clientY + ev.touches[1].clientY) / 2 - r.top;
    PINCH = { d0: pinchDist(ev.touches), z0: v.zoom, s: 1, fx: fx, fy: fy, pages: pages };
    pages.style.transformOrigin = (body.scrollLeft + fx) + 'px ' + (body.scrollTop + fy) + 'px';
  }, { passive: true });
  document.addEventListener('touchmove', function (ev) {
    if (!PINCH || ev.touches.length !== 2) return;
    ev.preventDefault();
    var z = Math.max(1, Math.min(PDF_MAXZ, PINCH.z0 * pinchDist(ev.touches) / PINCH.d0));
    PINCH.s = z / PINCH.z0; PINCH.pages.style.transform = 'scale(' + PINCH.s + ')';
  }, { passive: false });
  function pinchEnd(ev) {
    if (!PINCH || (ev.touches && ev.touches.length >= 2)) return;
    var P = PINCH; PINCH = null;
    P.pages.style.transform = ''; P.pages.style.transformOrigin = '';
    if (Math.abs(P.s - 1) > 0.03) pdfZoomTo(P.z0 * P.s, P.fx, P.fy);
  }
  document.addEventListener('touchend', pinchEnd); document.addEventListener('touchcancel', pinchEnd);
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
    var body = $('vbody');
    if (v.it.kind === 'img') {
      if (steps[i] === v.zoom) return;
      var im = body.querySelector('img'); if (!im) return;
      var fx = body.scrollWidth ? (body.scrollLeft + body.clientWidth / 2) / body.scrollWidth : .5, fy = body.scrollHeight ? (body.scrollTop + body.clientHeight / 2) / body.scrollHeight : .5;
      v.zoom = steps[i];
      body.classList.toggle('zoom', v.zoom > 1);
      im.style.width = v.zoom > 1 ? (v.zoom * 100) + '%' : '';
      body.scrollLeft = fx * body.scrollWidth - body.clientWidth / 2; body.scrollTop = fy * body.scrollHeight - body.clientHeight / 2;
      return;
    }
    if (!v.doc) return;
    var z = dir > 0 ? PDF_MAXZ : 1;
    [1, 1.5, 2, 3, 4].forEach(function (x) { if (dir > 0 ? (x > v.zoom + 0.01 && x < z) : (x < v.zoom - 0.01 && x > z)) z = x; });
    pdfZoomTo(z);
  }

  /* ---------- clics (un seul gestionnaire) ---------- */
  /* ---------- appui long sur un fichier ou un dossier = « Déplacer vers… » ---------- */
  var LP = null, LPDONE = 0;
  function lpTarget(r) {
    if (r.classList.contains('r2')) { var b = r.querySelector('[data-act=open]'), iid = b && b.getAttribute('data-id'); return iid && find(iid) ? { type: 'item', id: iid } : null; }
    var fid = r.getAttribute('data-act') === 'openF' ? r.getAttribute('data-id') : null, f = fid && FMAP[fid];
    return f && f.parent ? { type: 'folder', id: fid } : null; // une matière (sans parent) ne se déplace pas
  }
  function lpCancel() { if (LP) { clearTimeout(LP.t); LP.el.classList.remove('lpw'); LP = null; } }
  document.addEventListener('pointerdown', function (ev) {
    lpCancel();
    if (ev.button) return;
    var r = ev.target.closest('.row.r2, .ftile'); if (!r || ev.target.closest('.mn, .stb')) return;
    var info = lpTarget(r); if (!info) return;
    LP = { x: ev.clientX, y: ev.clientY, el: r };
    r.classList.add('lpw');
    LP.t = setTimeout(function () {
      var el = LP && LP.el; LP = null; if (!el) return;
      el.classList.remove('lpw'); LPDONE = Date.now();
      try { if (navigator.vibrate) navigator.vibrate(30); } catch (e) { }
      moveSheet(info.type, info.id);
    }, 550);
  }, true);
  document.addEventListener('pointermove', function (ev) { if (LP && (Math.abs(ev.clientX - LP.x) > 10 || Math.abs(ev.clientY - LP.y) > 10)) lpCancel(); }, true);
  ['pointerup', 'pointercancel'].forEach(function (n) { document.addEventListener(n, lpCancel, true); });
  window.addEventListener('scroll', lpCancel, true);
  /* le « clic » qui suit un appui long ne doit rien ouvrir (ni fermer la fenêtre qui vient de s'ouvrir) */
  window.addEventListener('click', function (ev) { if (Date.now() - LPDONE < 800) { LPDONE = 0; ev.stopPropagation(); ev.preventDefault(); } }, true);
  document.addEventListener('contextmenu', function (ev) { if (ev.target.closest && ev.target.closest('.row.r2, .ftile')) ev.preventDefault(); });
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
    else if (a === 'saveRename') { var v = ($('eTitle').value || '').trim().slice(0, 120); closeSheet(); if (v) { updItem(id, function (n) { n.title = v; }, tt('Modifié ✓', 'تم التعديل ✓')); if (VIEW && VIEW.it.id === id) { VIEW.it.title = v; $('vtitle').textContent = v; } if (AUD && AUD.it.id === id) { AUD.it.title = v; $('vtitle').textContent = v; $('aTitle').textContent = v; } } }
    else if (a === 'iMove') moveSheet('item', id);
    else if (a === 'doMove') doMove();
    else if (a === 'askDel') askDel(id);
    else if (a === 'doDel') doDel(id);
    else if (a === 'undo') { var f = UNDO; UNDO = null; $('toast').innerHTML = ''; if (f) f(); }
    else if (a === 'share') { var it = find(id); if (it) share(it); }
    else if (a === 'download') { var it2 = find(id); if (it2) download(it2); }
    else if (a === 'vclose') { if (VIEW || NE || REC || AUD) popLayer(false); }
    else if (a === 'newAudio') { closeSheet(); setTimeout(newAudio, 30); }
    else if (a === 'rStart') startRec();
    else if (a === 'rPause') { if (REC && REC.mr && REC.state === 'rec') { REC.mr.pause(); REC.acc += Date.now() - REC.t0; REC.state = 'paused'; drawRec(); } }
    else if (a === 'rResume') { if (REC && REC.mr && REC.state === 'paused') { REC.mr.resume(); REC.t0 = Date.now(); REC.state = 'rec'; drawRec(); } }
    else if (a === 'rStop') { if (stopRec(REC)) drawRec(); }
    else if (a === 'rSave') { if (REC && REC.state === 'done') popLayer(false); }
    else if (a === 'rFolder') { var r0 = REC; chooseFolderThen(tt('Ranger la note vocale', 'مكان التسجيل'), function (fid) { if (REC === r0) { REC.folder = fid; drawRec(); } }); PICK = REC.folder; document.querySelectorAll('#tree button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-id') === PICK); }); scrollTree(); }
    else if (a === 'rAskDiscard') sheet('<h2>' + tt('Jeter cet enregistrement ?', 'حذف هذا التسجيل؟') + '</h2><p>' + tt('Il ne sera pas enregistré.', 'لن يتم حفظه.') + ' (' + fmtDur(recElapsed()) + ')</p><div class="btns"><button class="b sec" data-act="close">' + tt('Garder', 'إبقاء') + '</button><button class="b dng" data-act="rDiscard">' + tt('Jeter', 'حذف') + '</button></div>');
    else if (a === 'rDiscard') { if (REC) REC.discard = true; closeSheet(); setTimeout(function () { if (REC) popLayer(false); toast(tt('Enregistrement jeté', 'تم حذف التسجيل')); }, 60); }
    else if (a === 'aPlay') { var ae = AUD && AUD.el; if (ae) { if (ae.paused) ae.play().catch(function () { toast(tt('Lecture impossible', 'تعذّر التشغيل')); }); else ae.pause(); } }
    else if (a === 'aSkip') audSkip(+el.getAttribute('data-s'));
    else if (a === 'vFull') { var vv = $('vid'); if (vv) { var rq = vv.requestFullscreen || vv.webkitEnterFullscreen || vv.webkitRequestFullscreen; if (rq) try { var pr = rq.call(vv); if (pr && pr.catch) pr.catch(function () { }); } catch (e) { } } }
    else if (a === 'ytExt') { var yi = find(id); if (yi) openLink(yi, true); }
    else if (a === 'aRate') { if (AUD) { var rs = [1, 1.25, 1.5, 2, 0.75], ri = (rs.indexOf(AUD.rate) + 1) % rs.length; AUD.rate = rs[ri]; if (AUD.el) AUD.el.playbackRate = AUD.rate; el.textContent = String(AUD.rate).replace('.', ',') + '×'; } }
    else if (a === 'aMemoEdit') memoSheet();
    else if (a === 'mTime') { var mt = $('mTxt'); if (mt && AUD && AUD.el) { var stamp = '[' + fmtDur(AUD.el.currentTime) + '] '; mt.value = mt.value + (mt.value && !/\n$/.test(mt.value) ? '\n' : '') + stamp; mt.focus(); } }
    else if (a === 'mSave') { var mv = ($('mTxt').value || '').slice(0, 5000); closeSheet(); updItem(id, function (n) { n.memo = mv; }, tt('Note enregistrée ✓', 'تم حفظ الملاحظة ✓')); setTimeout(drawMemo, 400); }
    else if (a === 'newNote') { closeSheet(); setTimeout(function () { newNote(''); }, 30); }
    else if (a === 'newLink') { closeSheet(); setTimeout(function () { linkSheet(null); }, 30); }
    else if (a === 'afterPick') { var cb = AFTERPICK, fid = PICK; if (!fid || !FMAP[fid]) { toast(tt('Choisissez un dossier', 'اختاري مجلدًا')); return; } AFTERPICK = null; closeSheet(); if (cb) setTimeout(function () { cb(fid); }, 30); }
    else if (a === 'edit') { var ie = find(id); closeSheet(); if (ie && ie.kind === 'note') { if (!(NE && NE.id === id)) setTimeout(function () { openNote(id); }, 30); } else if (ie) setTimeout(function () { linkSheet(id); }, 30); }
    else if (a === 'noteOk') { if (NE) popLayer(false); }
    else if (a === 'nCheck') { var ci = +el.getAttribute('data-i'); NE.checks[ci].d = !NE.checks[ci].d; NE.dirty = true; drawNote(); }
    else if (a === 'nAddImg') { if (NE) { $('nImgIn').value = ''; $('nImgIn').click(); } }
    else if (a === 'nImgDel') delNImg(+el.getAttribute('data-i'));
    else if (a === 'nImgView') viewNImg(+el.getAttribute('data-i'));
    else if (a === 'nImgClose') { if (NIV) popLayer(false); }
    else if (a === 'nImgZoom') el.classList.toggle('z');
    else if (a === 'nAddCk') { NE.checks.push({ t: '', d: false }); drawNote(NE.checks.length - 1); }
    else if (a === 'nDelCk') {
      var di = +el.getAttribute('data-i'), gone = NE.checks.splice(di, 1)[0], ne0 = NE; NE.dirty = true; drawNote();
      if (gone && gone.t.trim()) toast(tt('Élément retiré', 'أزيل العنصر'), function () { if (NE === ne0) { NE.checks.splice(di, 0, gone); drawNote(); } });
    }
    else if (a === 'nColor') { NE.color = el.getAttribute('data-c'); NE.dirty = true; drawNote(); }
    else if (a === 'nFolder') { var ne1 = NE; chooseFolderThen(tt('Ranger la note', 'مكان الملاحظة'), function (fid) { if (NE === ne1) { NE.folder = fid; NE.dirty = true; drawNote(); } }); PICK = NE.folder; document.querySelectorAll('#tree button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-id') === PICK); }); }
    else if (a === 'lPaste') { navigator.clipboard.readText().then(function (t) { var u = normUrl(t); if (u) $('lUrl').value = u; else toast(tt('Aucun lien dans le presse-papiers', 'لا يوجد رابط منسوخ')); }).catch(function () { toast(tt('Collez avec un appui long', 'الصقي بالضغط المطوّل')); }); }
    else if (a === 'lSave') saveLink();
    else if (a === 'zoom') zoomView(+el.getAttribute('data-z'));
    else if (a === 'pgGo') { if (VIEW && VIEW.doc) goPage(VIEW.cur + (+el.getAttribute('data-d'))); }
    else if (a === 'rec') { U.rec = el.getAttribute('data-r'); render(); }
    else if (a === 'bkOpen') backupSheet();
    else if (a === 'bkGo') { var sc = $('bkScope') ? $('bkScope').value : ''; doBackup(sc); }
    else if (a === 'bkDl') bkDownload();
    else if (a === 'bkShare') bkShare();
    else if (a === 'rsOpen') { $('zipIn').value = ''; $('zipIn').click(); }
    else if (a === 'rsGo') doRestore();
    else if (a === 'favQ') { var fq0 = find(id); if (fq0) updItem(id, function (n) { n.fav = !n.fav; }, !fq0.fav ? tt('Ajouté aux favoris ⭐', 'أضيف إلى المفضلة ⭐') : tt('Retiré des favoris', 'أزيل من المفضلة')); }
    else if (a === 'sortSheet') sortSheet();
    else if (a === 'setSort') { SET.sort = el.getAttribute('data-s'); saveSet(); closeSheet(); render(); }
    else if (a === 'fsFocus') { var fqi = $('fq'); if (fqi) { fqi.focus(); fqi.scrollIntoView({ block: 'center' }); } }
    else if (a === 'setLang') { SET.lang = el.getAttribute('data-l'); saveSet(); applyLang(); render(); }
  });
  $('fileIn').addEventListener('change', function () { var fs = Array.prototype.slice.call(this.files || []); if (fs.length) addSheet(fs); });
  $('nImgIn').addEventListener('change', function () { var fs = Array.prototype.slice.call(this.files || []); if (fs.length) addNImgs(fs); });
  $('zipIn').addEventListener('change', function () { var f = this.files && this.files[0]; if (f) restoreFile(f); });
  $('imgIn').addEventListener('change', function () {
    var f = this.files && this.files[0]; if (!f || !FEDIT) return;
    imgThumb(f, 320).then(function (b) {
      if (!b || !FEDIT) { toast(tt('Image illisible', 'تعذّرت قراءة الصورة')); return; }
      if (FEDIT.newImgUrl) { try { URL.revokeObjectURL(FEDIT.newImgUrl); } catch (e) { } }
      FEDIT.newImg = b; FEDIT.newImgUrl = URL.createObjectURL(b); FEDIT.delImg = false;
      folderSheet(FEDIT.id, FEDIT.parent);
    });
  });
  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (AUD && t.id === 'aSeek') { AUD.dragging = false; if (AUD.el) AUD.el.currentTime = t.value / 1000 * audDur(); audUi(); }
  });
  document.addEventListener('keydown', function (ev) {
    var t = ev.target;
    if (NE && ev.key === 'Enter' && t.hasAttribute && t.hasAttribute('data-ck')) { ev.preventDefault(); var i = +t.getAttribute('data-ck'); NE.checks.splice(i + 1, 0, { t: '', d: false }); NE.dirty = true; drawNote(i + 1); }
  });
  /* champs de recherche et prénom (affichage mis à jour sans perdre le clavier) */
  document.addEventListener('input', function (ev) {
    var t = ev.target;
    if (t.id === 'q') { U.q = t.value; var r = $('results'); if (U.q.trim() && r) r.innerHTML = searchResults(U.q, null); else { render(); var q = $('q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } } }
    else if (t.id === 'fq') { U.fq = t.value; render(); var fq = $('fq'); if (fq) { fq.focus(); fq.setSelectionRange(fq.value.length, fq.value.length); } }
    else if (t.id === 'pName') { SET.name = t.value.slice(0, 40); saveSet(); }
    else if (REC && t.id === 'rTitle') REC.title = t.value;
    else if (AUD && t.id === 'aSeek') { AUD.dragging = true; var d0 = audDur(); t.style.setProperty('--p', (t.value / 10) + '%'); if ($('aCur')) $('aCur').textContent = fmtDur(t.value / 1000 * d0); }
    else if (NE && t.id === 'neTitle') { NE.title = t.value; NE.dirty = true; }
    else if (NE && t.id === 'neText') { NE.text = t.value; NE.dirty = true; grow(t); }
    else if (NE && t.hasAttribute && t.hasAttribute('data-ck')) { var i = +t.getAttribute('data-ck'); if (NE.checks[i]) { NE.checks[i].t = t.value; NE.dirty = true; } }
  });

  applyLang();
  refresh().then(handleShareIn);
})();
