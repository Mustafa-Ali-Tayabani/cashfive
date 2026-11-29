/* CashFive — tiny template runtime (holes, sc-for, sc-if, events, keyed-by-position patching) */
(function () {
  'use strict';
  var EVMAP = { onclick: 'click', oninput: 'input', onchange: 'change', onsubmit: 'submit', onfocus: 'focus', onmouseenter: 'mouseenter', onmouseleave: 'mouseleave', onkeydown: 'keydown', onblur: 'blur' };
  var HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  var WHOLE = /^\{\{\s*([^}]+?)\s*\}\}$/;

  function lookup(scope, path) {
    if (path === 'true') return true;
    if (path === 'false') return false;
    if (path === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    var parts = path.split('.'), v = scope;
    for (var i = 0; i < parts.length; i++) { if (v == null) return undefined; v = v[parts[i]]; }
    return v;
  }
  function str(v) { return v == null || v === false ? '' : (typeof v === 'object' ? styleStr(v) : String(v)); }
  function styleStr(o) {
    if (Array.isArray(o)) return o.join(' ');
    return Object.keys(o).map(function (k) { return k.replace(/[A-Z]/g, function (m) { return '-' + m.toLowerCase(); }) + ':' + o[k]; }).join(';');
  }
  function interp(s, scope) { return s.replace(HOLE, function (_, p) { return str(lookup(scope, p)); }); }

  /* compile DOM template into a light tree */
  function compile(node) {
    if (node.nodeType === 3) return { t: 3, v: node.nodeValue, dyn: node.nodeValue.indexOf('{{') >= 0 };
    if (node.nodeType === 11) { var fr = { t: 1, tag: '#frag', attrs: [], ev: [], kids: [] }; for (var q = node.firstChild; q; q = q.nextSibling) { var qc = compile(q); if (qc) fr.kids.push(qc); } return fr; }
    if (node.nodeType !== 1) return null;
    var tag = node.localName;
    var c = { t: 1, tag: tag, ns: node.namespaceURI, attrs: [], ev: [], kids: [] };
    for (var i = 0; i < node.attributes.length; i++) {
      var a = node.attributes[i], n = a.name;
      if (n.indexOf('hint-') === 0) continue;
      if (EVMAP[n.toLowerCase()]) { var m = WHOLE.exec(a.value); if (m) c.ev.push([EVMAP[n.toLowerCase()], m[1]]); continue; }
      var w = WHOLE.exec(a.value);
      c.attrs.push({ n: n, ns: a.namespaceURI, v: a.value, whole: w ? w[1] : null, dyn: a.value.indexOf('{{') >= 0 });
    }
    var src = tag === 'template' ? node.content : node;
    for (var k = src.firstChild; k; k = k.nextSibling) { var cc = compile(k); if (cc) c.kids.push(cc); }
    return c;
  }

  /* render compiled tree to vnodes */
  function renderKids(kids, scope, out) {
    for (var i = 0; i < kids.length; i++) renderNode(kids[i], scope, out);
    return out;
  }
  function attrOf(c, name) { for (var i = 0; i < c.attrs.length; i++) if (c.attrs[i].n === name) return c.attrs[i]; return null; }
  function renderNode(c, scope, out) {
    if (c.t === 3) { out.push({ t: 3, v: c.dyn ? interp(c.v, scope) : c.v }); return; }
    if (c.tag === 'sc-if') {
      var va = attrOf(c, 'value'); var cond = va ? (va.whole ? lookup(scope, va.whole) : va.v) : false;
      if (cond && !(Array.isArray(cond) && !cond.length)) renderKids(c.kids, scope, out);
      return;
    }
    if (c.tag === 'sc-for') {
      var la = attrOf(c, 'list'), aa = attrOf(c, 'as');
      var list = la && la.whole ? lookup(scope, la.whole) : null, as = aa ? aa.v : 'item';
      if (list && list.length) for (var j = 0; j < list.length; j++) {
        var s = Object.create(scope); s[as] = list[j]; s.$index = j; renderKids(c.kids, s, out);
      }
      return;
    }
    var v = { t: 1, tag: c.tag, ns: c.ns, attrs: {}, ev: {}, kids: [] };
    for (var i = 0; i < c.attrs.length; i++) {
      var a = c.attrs[i], val;
      if (a.whole) { val = lookup(scope, a.whole); if (val === true) val = (a.n === 'value' ? 'true' : ''); else if (val === false || val == null) val = null; else val = str(val); }
      else val = a.dyn ? interp(a.v, scope) : a.v;
      v.attrs[a.n] = val;
    }
    for (var e = 0; e < c.ev.length; e++) { var fn = lookup(scope, c.ev[e][1]); if (typeof fn === 'function') v.ev[c.ev[e][0]] = fn; }
    renderKids(c.kids, scope, v.kids);
    out.push(v);
  }

  /* DOM creation + patching (keeps imperative class/style changes unless the template value changes) */
  var SVGNS = 'http://www.w3.org/2000/svg';
  function create(v) {
    if (v.t === 3) { var tn = document.createTextNode(v.v); tn.__v = v; return tn; }
    var el = v.ns && v.ns !== 'http://www.w3.org/1999/xhtml' ? document.createElementNS(v.ns, v.tag) : document.createElement(v.tag);
    el.__a = {}; el.__ev = {};
    setAttrs(el, {}, v.attrs);
    setEvents(el, v.ev);
    for (var i = 0; i < v.kids.length; i++) el.appendChild(create(v.kids[i]));
    if (v.tag === 'video' && v.attrs.muted != null) { el.muted = true; el.defaultMuted = true; }
    if (v.tag === 'select' && v.attrs.value != null) el.value = v.attrs.value;
    el.__v = v;
    return el;
  }
  function setAttrs(el, old, nu) {
    var k;
    for (k in old) if (!(k in nu) || nu[k] == null) { if (old[k] != null) el.removeAttribute(k); }
    for (k in nu) {
      var val = nu[k];
      if (val == null) { if (k === 'checked') el.checked = false; continue; }
      if (old[k] === val && el.__mounted) { if ((k === 'value') && el.value !== val && document.activeElement !== el) el.value = val; continue; }
      if (k === 'value' && ('value' in el) && el.tagName !== 'BUTTON' && el.tagName !== 'OPTION' && el.tagName !== 'LI') {
        if (el.value !== val) el.value = val;
        if (el.tagName === 'INPUT') el.setAttribute('value', val);
        continue;
      }
      if (k === 'checked') { el.checked = true; }
      try { el.setAttribute(k, val); } catch (e) { /* ignore invalid attr names */ }
    }
    if ('checked' in old && !('checked' in nu)) el.checked = false;
    el.__mounted = true;
  }
  function setEvents(el, ev) {
    el.__ev = ev;
    el.__evb = el.__evb || {};
    for (var t in ev) if (!el.__evb[t]) {
      el.__evb[t] = true;
      (function (type) {
        el.addEventListener(type, function (e) {
          if (type === 'submit') e.preventDefault();
          var f = el.__ev && el.__ev[type];
          if (f) f(e);
        });
      })(t);
    }
  }
  function same(a, v) {
    if (v.t === 3) return a.nodeType === 3;
    return a.nodeType === 1 && a.__v && a.__v.tag === v.tag;
  }
  function patchKids(parent, vkids) {
    var nodes = [];
    for (var n = parent.firstChild; n; n = n.nextSibling) if (n.__v) nodes.push(n);
    var i;
    for (i = 0; i < vkids.length; i++) {
      var v = vkids[i], cur = nodes[i];
      if (!cur) { parent.appendChild(create(v)); continue; }
      if (!same(cur, v)) { parent.replaceChild(create(v), cur); continue; }
      if (v.t === 3) { if (cur.nodeValue !== v.v) cur.nodeValue = v.v; cur.__v = v; continue; }
      var o = cur.__v;
      setAttrs(cur, o.attrs, v.attrs);
      setEvents(cur, v.ev);
      cur.__v = v;
      patchKids(cur, v.kids);
    }
    for (; i < nodes.length; i++) parent.removeChild(nodes[i]);
  }

  /* component base */
  function DCLogic(props) { this.props = props || {}; this.state = {}; }
  DCLogic.prototype.setState = function (p) {
    var s = typeof p === 'function' ? p(this.state, this.props) : p;
    this.state = Object.assign({}, this.state, s);
    if (this.__mount) this.__schedule();
  };
  DCLogic.prototype.forceUpdate = function () { if (this.__mount) this.__schedule(); };
  window.DCLogic = DCLogic;

  window.DCMount = function (Comp, tplEl, host, props) {
    var tree = compile(tplEl);
    var inst = new Comp(props);
    inst.props = props;
    var queued = false, mounted = false;
    function render() {
      queued = false;
      var vals = inst.renderVals ? inst.renderVals() : {};
      var scope = Object.assign(Object.create(props), inst.state, vals);
      var out = renderKids(tree.kids, scope, []);
      patchKids(host, out);
      if (!mounted) { mounted = true; inst.componentDidMount && inst.componentDidMount(); }
      else inst.componentDidUpdate && inst.componentDidUpdate();
    }
    inst.__schedule = function () { if (!queued) { queued = true; Promise.resolve().then(render); } };
    inst.__mount = true;
    render();
    return inst;
  };
})();


class Component extends DCLogic {
  constructor(props) {
    super(props);
    this.state = { cond: 'tbe', faq: 0, lang: 'fr', mega: 'phone', drawer: false, cart: [], cartOpen: false, ordered: false, favs: {}, toast: '', q: '', sold: false,
      view: 'home', promoOpen: false, promoCode: '', promoMsg: '', deliver: 'pickup', store: 'plainpalais', pay: 'card', sameBilling: true, wantNote: false, wantReview: false, addr2: false,
      f: { email: '', country: '', first: '', last: '', address: '', address2: '', city: '', region: '', zip: '', phone: '', card: '', exp: '', cvc: '', note: '' }, errors: {}, triedSubmit: false, done: null,
      menuHover: 'phone', rOpen: false, rStep: 1, rDevice: '', rIssues: [], rStore: 'plainpalais', rErr: {}, rErrIssue: false, rf: { model: '', desc: '', name: '', phone: '' },
      sf: { model: '', name: '', phone: '', price: '' }, sErr: {}, sPhotos: [] };
    this._raf = null;
  }
  componentDidMount() {
    var root = document.getElementById('cf-root');
    if (!root) return;
    var self = this;
    this._onLink = function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
      if (!a) return;
      e.preventDefault();
      var id = a.getAttribute('href').slice(1);
      if (id === 'repair') self.openRepair('');
      else if (id === 'shop') self.openShop('', '');
      else if (id.indexOf('cf-row-') === 0) self.openShop(id.slice(7), '');
      else self.go('home', id || null);
    };
    root.addEventListener('click', this._onLink);
    this._onKey = function (e) { if (e.key === 'Escape' && (self.state.rOpen || self.state.drawer)) self.setState({ rOpen: false, drawer: false }); };
    document.addEventListener('keydown', this._onKey);
    if ((this.props.motion ?? true) === false) return;
    root.classList.add('cf-js');
    this._io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-in'); self._io.unobserve(e.target); } });
    }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
    this._observe = function () { root.querySelectorAll('.cf-rev:not(.is-in)').forEach(function (el) { self._io.observe(el); }); };
    this._observe();
    // fallback: the canvas can mount the page before it is visible, so IntersectionObserver may miss the first screen
    this._kick = function () { var lim = Math.min(window.innerHeight || 900, (window.screen && screen.height) || 900) + 80; root.querySelectorAll('.cf-rev:not(.is-in)').forEach(function (el) { if (el.getBoundingClientRect().top < lim) el.classList.add('is-in'); }); };
    this._kt = [setTimeout(this._kick, 250), setTimeout(this._kick, 1200), setTimeout(this._kick, 3000)];
    window.addEventListener('resize', this._kick);
    var head = document.getElementById('cf-head');
    this._setHH = function () { if (head) { var h = Math.round(head.getBoundingClientRect().height); if (h && h !== self._hh) { self._hh = h; root.style.setProperty('--cf-hh', h + 'px'); } } };
    this._setHH(); window.addEventListener('resize', this._setHH); this._hhT = setInterval(this._setHH, 500);
    this._onScroll = function () {
      var y = window.scrollY || 0;
      var pars = root.querySelectorAll('.cf-par');
      if (head) head.classList.toggle('is-scrolled', y > 10);
      pars.forEach(function (el) { var s = parseFloat(el.getAttribute('data-speed') || '0.1'); el.style.transform = 'translateY(' + (-y * s).toFixed(1) + 'px)'; });
    };
    window.addEventListener('scroll', this._onScroll, { passive: true });
    // film hero: one looping clip per chapter, the active one follows scroll
    var film = document.getElementById('cf-film'), fbar = document.getElementById('cf-film-p');
    if (film) {
      var chaps = film.querySelectorAll('.cf-chap'), rails = film.querySelectorAll('.cf-rail li'), hint = film.querySelector('.cf-hint'), vids = film.querySelectorAll('.cf-fv');
      var n = chaps.length, fcur = 0, lastC = -1;
      vids.forEach(function (v) { try { v.muted = true; } catch (e) {} });
      var frame = function () {
        var r = film.getBoundingClientRect(), vh = window.innerHeight || 800;
        var total = Math.max(1, r.height - vh), pr = Math.min(1, Math.max(0, -r.top / total));
        fcur += (pr - fcur) * 0.16;
        var c = Math.min(n - 1, Math.floor(pr * n));
        if (c !== lastC) {
          chaps.forEach(function (ch, i) { ch.classList.toggle('is-on', i === c); });
          rails.forEach(function (rl, i) { rl.classList.toggle('is-on', i === c); });
          vids.forEach(function (v, i) {
            var on = i === c; v.classList.toggle('on', on);
            try { if (on) { v.currentTime = 0; var pp = v.play(); if (pp && pp.catch) pp.catch(function () {}); } else if (!v.paused) { v.pause(); } } catch (e) {}
            if (i === c + 1 && v.preload !== 'auto') v.preload = 'auto';
          });
          lastC = c;
        }
        if (fbar) fbar.style.width = (fcur * 100).toFixed(2) + '%';
        if (hint) hint.style.opacity = pr > 0.03 ? '0' : '1';
        self._filmRaf = requestAnimationFrame(frame);
      };
      self._filmRaf = requestAnimationFrame(frame);
    }
    root.querySelectorAll('video[data-loop]').forEach(function (v) { try { v.muted = true; var pp = v.play(); if (pp && pp.catch) pp.catch(function () {}); } catch (e) {} });

    this._onScroll();
    var cur = document.getElementById('cf-cur'), ring = document.getElementById('cf-ring');
    if (cur && ring && window.matchMedia('(pointer: fine)').matches) {
      var mx = 0, my = 0, rx = 0, ry = 0;
      this._onMove = function (e) {
        mx = e.clientX; my = e.clientY;
        root.classList.add('cf-cursor-on');
        cur.style.transform = 'translate(' + mx + 'px,' + my + 'px)';
        var t = e.target && e.target.closest ? e.target : null;
        var view = t && t.closest('[data-cursor="view"]');
        var link = t && t.closest('a, button, select, input, label');
        var dark = t && t.closest('.cf-dark');
        ring.classList.toggle('is-view', !!view && !(link && link.tagName === 'BUTTON'));
        ring.classList.toggle('is-link', !!link && !view);
        ring.classList.toggle('is-dark', !!dark);
      };
      this._onLeave = function () { root.classList.remove('cf-cursor-on'); };
      var loop = function () { rx += (mx - rx) * 0.16; ry += (my - ry) * 0.16; ring.style.transform = 'translate(' + rx.toFixed(1) + 'px,' + ry.toFixed(1) + 'px)'; self._raf = requestAnimationFrame(loop); };
      window.addEventListener('mousemove', this._onMove, { passive: true });
      document.addEventListener('mouseleave', this._onLeave);
      this._raf = requestAnimationFrame(loop);
    }
  }
  componentDidUpdate() { if (this._observe) this._observe(); }
  componentWillUnmount() {
    var root = document.getElementById('cf-root');
    if (root && this._onLink) root.removeEventListener('click', this._onLink);
    if (this._onKey) document.removeEventListener('keydown', this._onKey);
    if (this._io) this._io.disconnect();
    if (this._onScroll) window.removeEventListener('scroll', this._onScroll);
    if (this._onMove) window.removeEventListener('mousemove', this._onMove);
    if (this._onLeave) document.removeEventListener('mouseleave', this._onLeave);
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this._filmRaf) cancelAnimationFrame(this._filmRaf);
    if (this._hhT) clearInterval(this._hhT);
    if (this._setHH) window.removeEventListener('resize', this._setHH);
    if (this._kt) this._kt.forEach(clearTimeout);
    if (this._kick) window.removeEventListener('resize', this._kick);
    if (this._tt) clearTimeout(this._tt);
  }
  addToCart(p) {
    var self = this;
    var cart = this.state.cart.slice();
    var found = cart.find(function (c) { return c.id === p.id; });
    if (found) { cart = cart.map(function (c) { return c.id === p.id ? Object.assign({}, c, { qty: c.qty + 1 }) : c; }); }
    else { cart.push({ id: p.id, name: p.name, price: p.price, img: p.img || '', mark: p.mark || '', qty: 1 }); }
    if (this._tt) clearTimeout(this._tt);
    this.setState({ cart: cart, ordered: false, toast: '« ' + p.name + ' » ajouté au panier' });
    this._tt = setTimeout(function () { self.setState({ toast: '' }); }, 2600);
  }
  openShop(k, sub) {
    this.setState({ shopKey: k || '', shopSub: sub || '', shopSort: 'pop', drawer: false });
    this.go('shop');
  }
  openRepair(dev) {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    this.setState({ rOpen: true, drawer: false, cartOpen: false, rStep: dev ? 2 : 1, rDevice: dev || '', rIssues: [], rErr: {}, rErrIssue: false });
  }
  go(view, anchor) {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    this.setState({ view: view, cartOpen: false, drawer: false, toast: '' });
    setTimeout(function () {
      var el = anchor ? document.getElementById(anchor) : null;
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); else window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 30);
  }
  validate() {
    var f = this.state.f, e = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = 'Veuillez saisir une adresse e-mail valide.';
    if (!f.country) e.country = 'Veuillez choisir un pays/région.';
    if (!f.first.trim()) e.first = 'Le prénom est requis.';
    if (!f.last.trim()) e.last = 'Le nom est requis.';
    if (!f.address.trim()) e.address = 'L’adresse est requise.';
    if (!f.city.trim()) e.city = 'La ville est requise.';
    if (!/^\d{4,5}$/.test(f.zip.trim())) e.zip = 'Code postal invalide (4 ou 5 chiffres).';
    if (this.state.pay === 'card') {
      var digits = f.card.replace(/\D/g, '');
      if (digits.length < 13 || digits.length > 19) e.card = 'Numéro de carte invalide.';
      var m = f.exp.replace(/\s/g, '').match(/^(\d{2})\/?(\d{2})$/);
      if (!m || +m[1] < 1 || +m[1] > 12) e.exp = 'Format attendu : MM / AA.';
      if (!/^\d{3,4}$/.test(f.cvc.trim())) e.cvc = 'Code à 3 ou 4 chiffres.';
    }
    return e;
  }
  setQty(id, d) {
    var cart = this.state.cart.map(function (c) { return c.id === id ? Object.assign({}, c, { qty: c.qty + d }) : c; }).filter(function (c) { return c.qty > 0; });
    this.setState({ cart: cart });
  }
  renderVals() {
    var accent = this.props.accent ?? '#B33038';
    var self = this;
    var L = this.state.lang;
    var T = {
      fr: { it: 'Informatique', game: 'Jeux Vidéos', bag: 'Maroquinerie', watch: 'Montres & Bijoux', phone: 'Smartphone', repair: 'Réparation', sell: 'Vendre', search: 'Ex : iPhone, MacBook, Rolex, sac Louis Vuitton…', w1: 'Achetez.', w2: 'Vendez.', w3: 'Réparez.', tail: 'Au meilleur prix à Genève.', sub: 'Smartphones, ordinateurs, montres & or, jeux vidéo, maroquinerie. Testés, garantis et payés immédiatement.', cta1: 'Estimez votre appareil', cta2: 'Voir la boutique', chip1: 'Service suisse', chip2: 'Garantie 1 an', chip3: 'Livraison rapide', s1: 'Produits en stock', s2: 'Clients satisfaits', s3: 'Garantie incluse', s4: 'Boutiques à Genève', prodTitle: 'Produits d’occasion certifiés', prodSub: 'Tous les articles sont testés, vérifiés et prêts pour leur prochain propriétaire.', services: 'Nos services', values: 'Confiance & valeurs', sellTitle: 'Réparez ou vendez votre smartphone', faq: 'Foire aux questions', reviews: 'Ce que disent nos clients', partners: 'Ils nous font confiance', seeAll: 'Voir tout', add: 'Ajouter au panier', badge: '398 avis Google · Genève', back: 'Retour', catsLabel: 'CATÉGORIES', langLabel: 'LANGUE', home: 'Accueil', about: 'Qui sommes-nous', count: 'articles testés et garantis' },
      en: { it: 'Computers', game: 'Video Games', bag: 'Leather Goods', watch: 'Watches & Jewelry', phone: 'Smartphones', repair: 'Repair', sell: 'Sell', search: 'E.g. iPhone, MacBook, Rolex, Louis Vuitton bag…', w1: 'Buy.', w2: 'Sell.', w3: 'Repair.', tail: 'At the best price in Geneva.', sub: 'Smartphones, computers, watches & gold, video games, leather goods. Tested, guaranteed and paid for immediately.', cta1: 'Estimate your device', cta2: 'Shop now', chip1: 'Swiss service', chip2: '1-year warranty', chip3: 'Fast delivery', s1: 'Products in stock', s2: 'Satisfied customers', s3: 'Warranty included', s4: 'Shops in Geneva', prodTitle: 'Certified pre-owned products', prodSub: 'All items are tested, checked and ready for their next owner.', services: 'Our services', values: 'Trust & values', sellTitle: 'Repair or sell your smartphone', faq: 'Frequently asked questions', reviews: 'What our customers say', partners: 'They trust us', seeAll: 'See all', add: 'Add to cart', badge: '398 Google reviews · Geneva', back: 'Back', catsLabel: 'CATEGORIES', langLabel: 'LANGUAGE', home: 'Home', about: 'Who we are', count: 'tested and guaranteed items' },
      de: { it: 'Informatik', game: 'Videospiele', bag: 'Lederwaren', watch: 'Uhren & Schmuck', phone: 'Smartphones', repair: 'Reparatur', sell: 'Verkaufen', search: 'z. B. iPhone, MacBook, Rolex, Louis-Vuitton-Tasche…', w1: 'Kaufen.', w2: 'Verkaufen.', w3: 'Reparieren.', tail: 'Zum besten Preis in Genf.', sub: 'Smartphones, Computer, Uhren & Gold, Videospiele, Lederwaren. Geprüft, mit Garantie und sofort bezahlt.', cta1: 'Gerät schätzen lassen', cta2: 'Zum Shop', chip1: 'Schweizer Service', chip2: '1 Jahr Garantie', chip3: 'Schnelle Lieferung', s1: 'Produkte auf Lager', s2: 'Zufriedene Kunden', s3: 'Garantie inklusive', s4: 'Geschäfte in Genf', prodTitle: 'Zertifizierte Gebrauchtprodukte', prodSub: 'Alle Artikel sind geprüft und bereit für ihren nächsten Besitzer.', services: 'Unsere Dienstleistungen', values: 'Vertrauen & Werte', sellTitle: 'Smartphone reparieren oder verkaufen', faq: 'Häufige Fragen', reviews: 'Was unsere Kunden sagen', partners: 'Sie vertrauen uns', seeAll: 'Alle ansehen', add: 'In den Warenkorb', badge: '398 Google-Bewertungen · Genf', back: 'Zurück', catsLabel: 'KATEGORIEN', langLabel: 'SPRACHE', home: 'Startseite', about: 'Über uns', count: 'geprüfte Artikel mit Garantie' },
      sq: { it: 'Informatikë', game: 'Lojëra video', bag: 'Lëkurë', watch: 'Ora & Bizhuteri', phone: 'Smartfonë', repair: 'Riparim', sell: 'Shitni', search: 'P.sh. iPhone, MacBook, Rolex, çantë Louis Vuitton…', w1: 'Blini.', w2: 'Shitni.', w3: 'Riparoni.', tail: 'Me çmimin më të mirë në Gjenevë.', sub: 'Smartfonë, kompjuterë, ora & ar, lojëra video, lëkurë. Të testuara, me garanci dhe të paguara menjëherë.', cta1: 'Vlerësoni pajisjen', cta2: 'Shiko dyqanin', chip1: 'Shërbim zviceran', chip2: 'Garanci 1 vit', chip3: 'Dërgesë e shpejtë', s1: 'Produkte në stok', s2: 'Klientë të kënaqur', s3: 'Garanci e përfshirë', s4: 'Dyqane në Gjenevë', prodTitle: 'Produkte të përdorura të certifikuara', prodSub: 'Të gjithë artikujt janë testuar, verifikuar dhe gati për pronarin e ri.', services: 'Shërbimet tona', values: 'Besim & vlera', sellTitle: 'Riparoni ose shitni smartfonin tuaj', faq: 'Pyetje të shpeshta', reviews: 'Çfarë thonë klientët tanë', partners: 'Ata na besojnë', seeAll: 'Shiko të gjitha', add: 'Shto në shportë', badge: '398 vlerësime Google · Gjenevë', back: 'Kthehu', catsLabel: 'KATEGORITË', langLabel: 'GJUHA', home: 'Kreu', about: 'Kush jemi ne', count: 'artikuj të testuar dhe me garanci' }
    };
    var t = T[L] || T.fr;
    var I = {
      iphone: 'assets/1a6a8b629fa759ef86ff3f74c5b82269.webp', macbook: 'assets/3e17a68095003232e7520f31f0eeddea.webp',
      cartier: 'assets/58a6da3636ebf8d15b8b94b485fdca3c.webp', fc: 'assets/1a344516abb59877215382ce75171d8b.webp',
      lv: 'assets/7c40c692baca5845b625712590b07684.webp', celine: 'assets/9151c38acb56dcec1eb5ff7ae7cb7160.webp',
      ysl: 'assets/4d625c010aeca3f58b96f6169c3053ab.webp', sw: 'assets/daa45ad5243c3fd70d3a06031d947654.webp',
      tag: 'assets/cedba86edb7cbba8e93564135c4888d1.webp', gucci: 'assets/4c08133711d023408f09b631a185ead8.webp',
      gold: 'assets/678c8c2f43212eba41470dfa2f19f492.webp', inoi: 'assets/581cccaf7bd7b094e53aa64c28f7111f.webp',
      mkp: 'assets/c3edd7e3b858bdbe40450050ac9c3d5e.webp', mka: 'assets/fc590056725d0b2364ca46263aa2e018.webp',
      mk11: 'assets/b8ebfbde9bac202aaa3a5425e628a08f.webp', tab: 'assets/081a574250311b206ce8f5dfdfa51f41.webp',
      metal: 'assets/86a250775494e1aa3bca3cfb2910bff1.webp', tory: 'assets/335b497a2ca5caaa48de3e65512cc13a.webp',
      furla: 'assets/6041938782ad0b93c59b49064ed4b3f9.webp', s26: 'assets/4b0b4963d947d8f6832addd1ab7df951.png',
      ip18pm: 'assets/47c7e3e653e673128f527f8e478c9254.png', apmax: 'assets/dda832b7f41b66b5d53aa176e9ac69b1.webp',
      appro: 'assets/b241edfc93e6b6ac4791adedce0465d5.webp', iporange: 'assets/c02f4db8a6420a804fd818a585786d27.png'
    };
    var catalog = {
      it: [
        { name: 'MacBook Air M4 16GB / 256GB', price: '799.90', tag: 'Testé', img: I.macbook },
        { name: 'Samsung Galaxy Tab Active3 64GB WiFi + Cellular', price: '99.90', tag: 'Testé', img: I.tab },
        { name: 'Samsung Galaxy Tab Active3 64GB WiFi + Cellular', price: '99.90', tag: 'Testé', img: I.tab },
        { name: 'Magic Keyboard iPad Pro 13′', price: '299.90', tag: 'Testé', img: I.mkp },
        { name: 'Magic Keyboard iPad Air 13, Pro 12.9', price: '279.90', tag: 'Testé', img: I.mka },
        { name: 'Magic Keyboard 11′', price: '249.90', tag: 'Testé', img: I.mk11 }
      ],
      game: [
        { name: 'Console Switch OLED sans dock', price: '169.90', tag: 'Testé', img: I.sw },
        { name: 'Jeux PS4 Far Cry 4', price: '5.90', tag: 'Jeu', mark: 'PS4' },
        { name: 'Jeux PSP Dragon Ball Z : Tenkaichi Tag Team Essentials', price: '3.90', tag: 'Jeu', mark: 'PSP' },
        { name: 'Jeux PS4 Call of Duty : Advanced Warfare Day One Edition', price: '6.90', tag: 'Jeu', mark: 'PS4' },
        { name: 'Jeux PS3 NBA 2K11', price: '3.90', tag: 'Jeu', mark: 'PS3' },
        { name: 'Jeux PS3 NBA 2K10', price: '2.90', tag: 'Jeu', mark: 'PS3' }
      ],
      bag: [
        { name: 'Sac à main Tory Burch', price: '99.90', tag: 'Testé', img: I.tory },
        { name: 'Porte-feuille Furla', price: '99.90', tag: 'Testé', img: I.furla },
        { name: 'Saint Laurent Sunset', price: '899.90', tag: 'Luxe vérifié', hot: true, img: I.ysl },
        { name: 'Sac à main Louis Vuitton Speedy Bandoulière 25', price: '1699.90', tag: 'Luxe vérifié', hot: true, img: I.lv },
        { name: 'Sac de voyage Gucci Ophidia', price: '499.00', tag: 'Luxe vérifié', hot: true, img: I.gucci },
        { name: 'Sac à main Celine Trio en cuir jaune', price: '699.90', tag: 'Luxe vérifié', hot: true, img: I.celine }
      ],
      watch: [
        { name: 'Montre Cartier Ballon Bleu 36CM', price: '3999.90', tag: 'Luxe vérifié', hot: true, img: I.cartier },
        { name: 'Montre METAL.CH chronographe', price: '159.90', tag: 'Testé', img: I.metal },
        { name: 'Montre METAL.CH chronographe', price: '159.90', tag: 'Testé', img: I.metal },
        { name: 'Pendentif OR 18CT 750', price: '699.90', tag: 'Or 18 ct', img: I.gold },
        { name: 'Montre Tag Heuer CA 1210-RO', price: '449.90', tag: 'Testé', img: I.tag },
        { name: 'Montre Frederique Constant Manufacture Worldtimer', price: '1899.00', tag: 'Luxe vérifié', hot: true, img: I.fc }
      ],
      phone: [
        { name: 'Samsung S26 FE 256GB Neuf', price: '579.90', tag: 'Neuf', hot: true, img: I.s26 },
        { name: 'Casque AirPods Max (Lightning)', price: '229.90', tag: 'Testé', img: I.apmax },
        { name: 'iPhone 18 Pro Max 256GB Neuf', price: '1349.90', tag: 'Neuf', hot: true, img: I.ip18pm },
        { name: 'AirPods Pro 2e génération', price: '149.90', tag: 'Testé', img: I.appro },
        { name: 'Inoi A35 Adventure 128GB', price: '129.90', tag: 'Testé', img: I.inoi },
        { name: 'iPhone 18 Pro Glacier 512GB Neuf', price: '1299.90', tag: 'Neuf', hot: true, img: I.iphone }
      ]
    };
    var meta = {
      it: { brands: ['Apple', 'MacBook', 'iPad', 'Samsung'], promo: 0, tag: 'COUP DE CŒUR' },
      game: { brands: ['Nintendo', 'PS4', 'PS3', 'PSP'], promo: 0, tag: 'CONSOLE' },
      bag: { brands: ['Louis Vuitton', 'Saint Laurent', 'Gucci', 'Celine', 'Furla'], promo: 3, tag: 'LUXE VÉRIFIÉ' },
      watch: { brands: ['Cartier', 'Frederique Constant', 'Tag Heuer', 'Or 18 ct'], promo: 0, tag: 'LUXE VÉRIFIÉ' },
      phone: { brands: ['iPhone', 'Samsung', 'AirPods', 'Inoi'], promo: 2, tag: 'NEUF' }
    };
    var order = ['it', 'game', 'bag', 'watch', 'phone'];
    var tagBase = 'position: absolute; top: 12px; left: 12px; padding: 6px 11px; border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; box-shadow: 0 6px 14px -8px rgba(19,20,58,.35); ';
    order.forEach(function (k) { catalog[k].forEach(function (p, i) { p.id = k + '-' + i; }); });
    var favs = this.state.favs;
    var mapP = function (p) {
      var fav = !!favs[p.id];
      return { id: p.id, name: p.name, price: p.price, tag: p.tag, img: p.img || '', mark: p.mark || '', hasImg: !!p.img, noImg: !p.img,
        tagStyle: tagBase + (p.hot ? 'background: ' + accent + '; color: #FFFFFF;' : 'background: #FFFFFF; color: #13143A;'),
        add: function (e) { if (e && e.stopPropagation) e.stopPropagation(); self.addToCart(p); },
        open: function () { self.setState({ product: p.id, pdQty: 1, pdThumb: 0 }); self.go('product'); },
        favOn: fav ? 'true' : 'false', favFill: fav ? 'currentColor' : 'none',
        favStyle: 'position: absolute; top: 12px; right: 12px; width: 40px; height: 40px; border-radius: 50%; border: 0; background: #FFFFFF; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; color: ' + (fav ? accent + '; opacity: 1; transform: none;' : '#13143A;'),
        toggleFav: function (e) { if (e && e.stopPropagation) e.stopPropagation(); var f = Object.assign({}, self.state.favs); if (f[p.id]) delete f[p.id]; else f[p.id] = true; self.setState({ favs: f }); } };
    };
    var rows = order.map(function (k) {
      var id = 'cf-row-' + k;
      var scroll = function (d) { var el = document.getElementById(id); if (el) el.scrollBy({ left: d * 632, behavior: 'smooth' }); };
      return { id: id, label: t[k], count: catalog[k].length + ' articles', goShop: function () { self.openShop(k, ''); }, items: catalog[k].map(mapP), prev: function () { scroll(-1); }, next: function () { scroll(1); } };
    });
    // product page
    var pid = this.state.product || 'phone-2';
    var pk = pid.split('-')[0], pi = +pid.split('-')[1];
    var praw = (catalog[pk] || catalog.phone)[pi] || catalog.phone[2];
    var pm = mapP(praw);
    var zooms = [{ s: 'width: 70%; height: 74%; object-fit: contain', l: 'Vue principale' }, { s: 'width: 120%; height: 120%; object-fit: cover; object-position: 30% 25%', l: 'Détail haut' }, { s: 'width: 120%; height: 120%; object-fit: cover; object-position: 70% 75%', l: 'Détail bas' }, { s: 'width: 55%; height: 60%; object-fit: contain; transform: rotate(-8deg)', l: 'Vue inclinée' }];
    var th = this.state.pdThumb || 0;
    var pd = Object.assign({}, pm, {
      catLabel: t[pk], mark: praw.mark || '',
      imgStyle: 'position: relative; ' + zooms[th].s + '; filter: drop-shadow(0 30px 30px rgba(19,20,58,.22))',
      thumbs: zooms.map(function (z, i) { return { label: z.l, pick: function () { self.setState({ pdThumb: i }); },
        imgStyle: z.s.replace(/width: \d+%; height: \d+%/, 'width: 100%; height: 100%') + '; mix-blend-mode: multiply',
        style: 'aspect-ratio: 1 / 1; border-radius: 16px; overflow: hidden; background: #F5F5F9; display: flex; align-items: center; justify-content: center; cursor: pointer; padding: 8px; border: ' + (i === th ? '2px solid #13143A' : '2px solid transparent') }; }),
      favBig: 'flex: none; width: 58px; height: 58px; border-radius: 14px; border: 1px solid #E2E2EA; background: #FFFFFF; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; color: ' + (favs[praw.id] ? accent : '#13143A'),
      goCat: function () { self.openShop(pk, ''); },
      related: catalog[pk].filter(function (x) { return x.id !== praw.id; }).concat(catalog[pk === 'phone' ? 'it' : 'phone'].slice(0, 2)).slice(0, 6).map(mapP)
    });
    // ---------- header: parent → child categories ----------
    var openP = function (k, i) { var f = function () { var p = catalog[k][i]; self.setState({ product: p.id, pdQty: 1, pdThumb: 0 }); self.go('product'); }; f._p = catalog[k][i]; return f; };
    var row = function (k) { return function () { self.setState({ mega: k }); self.go('home', 'cf-row-' + k); }; };
    var rep = function (dev) { var f = function () { self.openRepair(dev); }; f._rep = true; return f; };
    var sell = function () { self.go('home', 'sell'); };
    var ICO = { wrench: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z', cash: 'M3 7h18v10H3zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z' };
    var L2 = function (label, go) {
      var p = go._p, ic = go === sell ? ICO.cash : (go._rep ? ICO.wrench : (label.indexOf('WhatsApp') !== -1 ? ICO.chat : ICO.grid));
      return { label: label, go: go, hasImg: !!(p && p.img), noImg: !(p && p.img), img: p && p.img ? p.img : '', icon: ic, hasMeta: !!p, meta: p ? 'CHF ' + p.price + ' · ' + p.tag : '' };
    };
    var megaSubs = { phone: 'iPhone, Samsung et AirPods neufs ou testés.', it: 'MacBook, tablettes et accessoires vérifiés.', watch: 'Montres de luxe authentifiées et bijoux en or.', bag: 'Maroquinerie de luxe vérifiée.', game: 'Consoles et jeux PlayStation à petits prix.' };
    var SUBS = {
      phone: [
        { title: 'Apple', subs: [{ label: 'iPhone', kw: ['iphone'] }, { label: 'AirPods', kw: ['airpods'] }] },
        { title: 'Android & autres', subs: [{ label: 'Samsung Galaxy', kw: ['samsung'] }, { label: 'Inoi', kw: ['inoi'] }] },
        { title: 'Par état', subs: [{ label: 'Neuf', tag: 'Neuf' }, { label: 'Testé & garanti', tag: 'Testé' }] }
      ],
      it: [
        { title: 'Ordinateurs', subs: [{ label: 'MacBook', kw: ['macbook'] }] },
        { title: 'Tablettes', subs: [{ label: 'Samsung Galaxy Tab', kw: ['tab active'] }] },
        { title: 'Accessoires', subs: [{ label: 'Magic Keyboard', kw: ['keyboard'] }] }
      ],
      watch: [
        { title: 'Montres de luxe', subs: [{ label: 'Cartier', kw: ['cartier'] }, { label: 'Frederique Constant', kw: ['frederique'] }, { label: 'Tag Heuer', kw: ['tag heuer'] }] },
        { title: 'Montres', subs: [{ label: 'Chronographes', kw: ['chronographe'] }] },
        { title: 'Bijoux', subs: [{ label: 'Or 18 ct', kw: ['or 18'] }] }
      ],
      bag: [
        { title: 'Sacs', subs: [{ label: 'Sacs à main', kw: ['sac à main', 'saint laurent'] }, { label: 'Sacs de voyage', kw: ['voyage'] }] },
        { title: 'Petite maroquinerie', subs: [{ label: 'Portefeuilles', kw: ['porte-feuille'] }] },
        { title: 'Marques', subs: [{ label: 'Louis Vuitton', kw: ['louis vuitton'] }, { label: 'Saint Laurent', kw: ['saint laurent'] }, { label: 'Gucci', kw: ['gucci'] }, { label: 'Celine', kw: ['celine'] }] }
      ],
      game: [
        { title: 'Consoles', subs: [{ label: 'Nintendo Switch', kw: ['switch'] }] },
        { title: 'Jeux', subs: [{ label: 'Jeux PS4', kw: ['ps4'] }, { label: 'Jeux PS3', kw: ['ps3'] }, { label: 'Jeux PSP', kw: ['psp'] }] }
      ]
    };
    var subMatch = function (p, sb) { if (!sb) return true; if (sb.tag) return p.tag === sb.tag; var n = p.name.toLowerCase(); return sb.kw.some(function (w) { return n.indexOf(w) !== -1; }); };
    var findSub = function (k, label) { var f = null; (SUBS[k] || []).forEach(function (g) { g.subs.forEach(function (sb) { if (sb.label === label) f = sb; }); }); return f; };
    var shop = function (k, sub) { return function () { self.openShop(k, sub || ''); }; };
    var CATICO = { phone: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2', it: 'M4 5h16v11H4zM2 19h20', watch: 'M9 3h6l1 4H8zM8 17h8l-1 4H9zM12 9v3l2 1M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z', bag: 'M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2', game: 'M6 9h12a4 4 0 0 1 0 8c-1.5 0-2.5-1-3.5-2h-5c-1 1-2 2-3.5 2a4 4 0 0 1 0-8zM8 11v3M6.5 12.5h3M16 12h.01M18 13.5h.01', repair: ICO.wrench, sell: ICO.cash };
    var L3 = function (label, go, k, sb) {
      var n = sb ? catalog[k].filter(function (p) { return subMatch(p, sb); }).length : 0;
      var ic = go === sell ? ICO.cash : (go._rep ? ICO.wrench : (label.indexOf('WhatsApp') !== -1 ? ICO.chat : (CATICO[k] || ICO.grid)));
      return { label: label, go: go, hasImg: false, noImg: true, img: '', icon: ic, hasMeta: !!sb, meta: n + (n > 1 ? ' articles' : ' article') };
    };
    var svc = {
      phone: [L3('Réparation téléphone', rep('phone')), L3('Pose de verre trempé', rep('phone')), L3('Vendre mon smartphone', sell)],
      it: [L3('Réparation ordinateur', rep('pc')), L3('Transfert de données', rep('pc')), L3('Vendre mon ordinateur', sell)],
      watch: [L3('Vérification de produits de luxe', rep('watch')), L3('Vendre ma montre ou mon or', sell)],
      bag: [L3('Vérification de produits de luxe', rep('watch')), L3('Vendre mon sac', sell)],
      game: [L3('Réparation de console', rep('game')), L3('Vendre ma console', sell)]
    };
    var colsBy = {};
    order.forEach(function (k) {
      colsBy[k] = SUBS[k].map(function (g) { return { title: g.title, links: g.subs.map(function (sb) { return L3(sb.label, shop(k, sb.label), k, sb); }) }; }).concat([{ title: 'Services', links: svc[k] }]);
    });
    colsBy.repair = [
      { title: 'Téléphone', links: [L3('Changement d’écran', rep('phone')), L3('Remplacement de batterie', rep('phone')), L3('Nettoyage', rep('phone')), L3('Pose de verre trempé', rep('phone'))] },
      { title: 'Ordinateur', links: [L3('Remplacement de composants', rep('pc')), L3('Tests & diagnostic', rep('pc')), L3('Nettoyage', rep('pc'))] },
      { title: 'Autres services', links: [L3('Installation de logiciels', rep('pc')), L3('Transfert de données', rep('pc')), L3('Réparation de trottinettes', rep('scooter')), L3('Vérification de produits de luxe', rep('watch'))] }
    ];
    colsBy.sell = [
      { title: 'Nous rachetons', links: [L3('Smartphones', sell), L3('Ordinateurs & tablettes', sell), L3('Montres & or', sell), L3('Maroquinerie de luxe', sell), L3('Consoles & jeux', sell)] },
      { title: 'Comment ça marche', links: [L3('1. Apportez votre appareil', sell), L3('2. Évaluation en 10–15 min', sell), L3('3. Payé immédiatement', sell)] },
      { title: 'Estimer', links: [L3('Estimation en ligne', sell), L3('Devis par WhatsApp', function () { window.open('https://wa.me/41225553234', '_blank'); })] }
    ];
    var navKeys = order.concat(['repair', 'sell']);
    var navLabel = { repair: t.repair, sell: t.sell };
    var mkey = this.state.mega in colsBy ? this.state.mega : 'phone';
    var navTabs = navKeys.map(function (k) {
      var on = mkey === k;
      return { label: t[k] || navLabel[k], cls: 'cf-nl' + (on ? ' is-on' : ''),
        style: k === 'repair' ? 'color: ' + accent + '; font-weight: 600' : (k === 'sell' ? 'font-weight: 600' : ''),
        pick: function () { if (self.state.mega !== k) self.setState({ mega: k }); },
        icon: CATICO[k], go: k === 'repair' ? rep('') : (k === 'sell' ? sell : shop(k)) };
    });
    var megaCols = colsBy[mkey].map(function (c) { return { title: c.title, links: c.links, n: c.links.length }; });
    var headBy = {
      repair: { kicker: 'ATELIER CASHFIVE', title: t.repair, sub: 'Écran, batterie, composants, nettoyage — diagnostic rapide et garantie 3 mois.', cta: 'Demander un devis', go: rep('') },
      sell: { kicker: 'RACHAT IMMÉDIAT', title: t.sell, sub: 'Apportez votre appareil : évaluation en 10–15 min, payé en espèces ou par virement.', cta: 'Estimer mon appareil', go: sell }
    };
    var megaHead = headBy[mkey] || { kicker: catalog[mkey].length + ' ARTICLES EN STOCK', title: t[mkey], sub: { phone: 'iPhone, Samsung et AirPods neufs ou testés.', it: 'MacBook, tablettes et accessoires vérifiés.', watch: 'Montres de luxe authentifiées et bijoux en or.', bag: 'Maroquinerie de luxe vérifiée.', game: 'Consoles et jeux PlayStation à petits prix.' }[mkey], cta: 'Tout voir', go: shop(mkey) };
    var featBy = {
      repair: { tag: 'ATELIER', title: 'Réparation express', sub: 'Garantie 3 mois · sans frais cachés', cta: 'Demander un devis', img: I.iporange, go: rep('') },
      sell: { tag: 'RACHAT', title: 'Estimez votre appareil', sub: 'Payé cash en 10–15 min', cta: 'Estimer maintenant', img: I.ip18pm, go: sell }
    };
    var megaFeat = featBy[mkey];
    if (!megaFeat) {
      var fp = catalog[mkey][meta[mkey].promo];
      megaFeat = { tag: meta[mkey].tag, title: fp.name, sub: 'CHF ' + fp.price, cta: 'Voir le produit', img: fp.img || I.sw, go: openP(mkey, meta[mkey].promo) };
    }

    // ---------- full-screen menu ----------
    var menuMeta = {
      phone: { img: 'assets/c02f4db8a6420a804fd818a585786d27.png', tag: 'NEUF & TESTÉ', sub: 'iPhone, Samsung, AirPods — testés et garantis 1 an.' },
      it: { img: 'assets/c6dd2a96968434e6d29c6ae3cec5e089.png', tag: 'INFORMATIQUE', sub: 'MacBook, tablettes et Magic Keyboard vérifiés.' },
      watch: { img: I.cartier, tag: 'LUXE VÉRIFIÉ', sub: 'Cartier, Frederique Constant, Tag Heuer, or 18 ct.' },
      bag: { img: I.ysl, tag: 'LUXE VÉRIFIÉ', sub: 'Louis Vuitton, Saint Laurent, Gucci, Celine.' },
      game: { img: I.sw, tag: 'CONSOLES & JEUX', sub: 'Nintendo Switch, jeux PS4, PS3 et PSP.' },
      repair: { img: I.iporange, tag: 'ATELIER', sub: 'Écran, batterie, composants — garantie 3 mois.' },
      sell: { img: 'assets/a7400164024a1b06ab06f3755094e96f.webp', tag: 'RACHAT IMMÉDIAT', sub: 'Évaluation en 10–15 min, payé en espèces ou par virement.' }
    };
    var mh = this.state.menuHover || 'phone';
    var menuItems = navKeys.map(function (k, i) {
      var on = mh === k;
      return { n: '0' + (i + 1), label: t[k] || navLabel[k],
        hover: function () { if (self.state.menuHover !== k) self.setState({ menuHover: k }); },
        go: k === 'repair' ? rep('') : (k === 'sell' ? sell : shop(k)),
        style: 'width: 100%; display: flex; align-items: center; gap: 12px; padding: 8px 0; border: 0; border-bottom: 1px solid rgba(255,255,255,.1); background: none; cursor: pointer; font-family: Inter Tight, sans-serif; font-weight: 600; font-size: clamp(26px, 3.2vw, 44px); letter-spacing: -0.035em; line-height: 1.1; animation-delay: ' + (0.05 + i * 0.05) + 's; color: ' + (on ? '#FFFFFF' : 'rgba(255,255,255,.5)') + ';' };
    });
    var mm2 = menuMeta[mh];
    var menuPrev = { label: t[mh] || navLabel[mh], img: mm2.img, tag: mm2.tag, sub: mm2.sub, count: catalog[mh] ? catalog[mh].length + ' articles' : (mh === 'repair' ? 'Garantie 3 mois' : 'Payé cash') };
    var langPills = ['fr', 'en', 'de', 'sq'].map(function (c) {
      var on = L === c;
      return { code: c.toUpperCase(), on: on ? 'true' : 'false', set: function () { self.setState({ lang: c }); },
        style: 'min-width: 52px; height: 44px; padding: 0 14px; border-radius: 999px; font-size: 13px; font-weight: 700; cursor: pointer; ' + (on ? 'background: #FFFFFF; color: #13143A; border: 1px solid #FFFFFF;' : 'background: transparent; color: #FFFFFF; border: 1px solid rgba(255,255,255,.25);') };
    });

    // ---------- repair request ----------
    var R = this.state;
    var devs = [
      { id: 'phone', label: 'Smartphone', img: I.iporange }, { id: 'pc', label: 'Ordinateur', img: I.macbook }, { id: 'tablet', label: 'Tablette', img: I.tab },
      { id: 'game', label: 'Console', img: I.sw }, { id: 'watch', label: 'Montre / luxe', img: I.tag }, { id: 'scooter', label: 'Trottinette', img: '' }
    ];
    var issuesBy = {
      phone: ['Écran cassé', 'Batterie', 'Connecteur de charge', 'Caméra', 'Nettoyage', 'Verre trempé', 'Autre'],
      pc: ['Remplacement de composants', 'Lenteur / nettoyage', 'Écran', 'Clavier', 'Installation de logiciels', 'Transfert de données', 'Autre'],
      tablet: ['Écran cassé', 'Batterie', 'Connecteur de charge', 'Autre'],
      game: ['Ne s’allume plus', 'Manette', 'Lecteur', 'Nettoyage', 'Autre'],
      watch: ['Vérification d’authenticité', 'Pile / batterie', 'Bracelet', 'Autre'],
      scooter: ['Pneu / chambre à air', 'Batterie', 'Freins', 'Autre']
    };
    var dLabel = (devs.find(function (d) { return d.id === R.rDevice; }) || {}).label || '';
    var rIss = R.rIssues || [];
    var pill = function (on) { return 'height: 42px; padding: 0 16px; border-radius: 999px; font-size: 14px; font-weight: 500; cursor: pointer; ' + (on ? 'background: #13143A; color: #FFFFFF; border: 1px solid #13143A;' : 'background: #FFFFFF; color: #13143A; border: 1px solid #DCDCE5;'); };
    var rStepN = R.rStep || 1;
    var rfs = {}; ['name', 'phone'].forEach(function (n) { rfs[n] = 'height: 50px; border-radius: 12px; padding: 0 14px; font-size: 15px; color: #13143A; border: ' + ((R.rErr || {})[n] ? '1.5px solid ' + accent + '; background: #FFF7F7' : '1px solid #D9D9E3'); });
    var repairVals = {
      repairOpen: !!R.rOpen, closeRepair: function () { self.setState({ rOpen: false }); },
      rIs1: rStepN === 1, rIs2: rStepN === 2, rIs3: rStepN === 3, rIsDone: rStepN === 4, rNotDone: rStepN < 4,
      rCanBack: rStepN > 1 && rStepN < 4, rNoBack: !(rStepN > 1 && rStepN < 4),
      rSteps: ['Appareil', 'Problème', 'Contact'].map(function (l, i) { var done = i + 1 <= rStepN; return { label: l, bar: 'height: 4px; border-radius: 4px; background: ' + (done ? accent : '#ECECF2'), lab: 'font-size: 12px; font-weight: 600; color: ' + (done ? '#13143A' : '#9A9BB0') }; }),
      rDevices: devs.map(function (d) { var on = R.rDevice === d.id; return { label: d.label, img: d.img || I.sw, on: on ? 'true' : 'false', pick: function () { self.setState({ rDevice: d.id, rIssues: [], rStep: 2 }); },
        style: 'border-radius: 18px; padding: 16px 12px; display: flex; flex-direction: column; align-items: center; gap: 10px; cursor: pointer; color: #13143A; ' + (on ? 'background: #FFFFFF; border: 2px solid #13143A;' : 'background: #F5F5F9; border: 2px solid transparent;') }; }),
      rDeviceLabel: dLabel,
      rIssues: (issuesBy[R.rDevice] || issuesBy.phone).map(function (x) { var on = rIss.indexOf(x) !== -1; return { label: x, on: on ? 'true' : 'false', style: pill(on),
        pick: function () { var a = (self.state.rIssues || []).slice(); var j = a.indexOf(x); if (j === -1) a.push(x); else a.splice(j, 1); self.setState({ rIssues: a, rErrIssue: false }); } }; }),
      rErrIssue: !!R.rErrIssue,
      rStores: [{ id: 'plainpalais', name: 'CashFive Plainpalais', addr: 'Rue Dancet 8, 1205 Genève' }, { id: 'cornavin', name: 'CashFive Cornavin', addr: 'Rue de Lausanne 30, 1201 Genève' }].map(function (s) { var on = (R.rStore || 'plainpalais') === s.id; return { name: s.name, addr: s.addr, on: on ? 'true' : 'false', pick: function () { self.setState({ rStore: s.id }); },
        style: 'text-align: left; padding: 14px 16px; border-radius: 14px; cursor: pointer; color: #13143A; background: #FFFFFF; border: ' + (on ? '2px solid #13143A' : '1px solid #E2E2EA') }; }),
      rf: R.rf, rfs: rfs, rErr: R.rErr || {},
      onRField: function (e) { var n = e.target.name; var f = Object.assign({}, self.state.rf); f[n] = e.target.value; var er = Object.assign({}, self.state.rErr); delete er[n]; self.setState({ rf: f, rErr: er }); },
      rBack: function () { self.setState({ rStep: Math.max(1, rStepN - 1) }); },
      rNextLabel: rStepN === 3 ? 'Envoyer la demande' : (rStepN === 4 ? 'Fermer' : 'Continuer'),
      rNextStyle: 'height: 52px; padding: 0 26px; border: 0; border-radius: 14px; font-size: 15px; font-weight: 600; cursor: pointer; color: #FFFFFF; background: ' + (rStepN === 1 && !R.rDevice ? '#B9BACB' : accent),
      rNext: function () {
        var s = self.state;
        if (rStepN === 1) { if (s.rDevice) self.setState({ rStep: 2 }); return; }
        if (rStepN === 2) { if (!(s.rIssues || []).length) { self.setState({ rErrIssue: true }); return; } self.setState({ rStep: 3 }); return; }
        if (rStepN === 3) { var er = {}; if (!s.rf.name.trim()) er.name = 1; if (s.rf.phone.replace(/\D/g, '').length < 9) er.phone = 1; if (Object.keys(er).length) { self.setState({ rErr: er }); return; } self.setState({ rStep: 4 }); return; }
        self.setState({ rOpen: false });
      },
      rSummary: dLabel + (R.rf.model ? ' (' + R.rf.model + ')' : '') + ' · ' + rIss.join(', ') + ' · ' + ((R.rStore || 'plainpalais') === 'cornavin' ? 'CashFive Cornavin' : 'CashFive Plainpalais'),
      repairPhone: rep('phone'), repairPc: rep('pc'), goSell: sell
    };
    // search
    var q = (this.state.q || '').trim().toLowerCase();
    var norm = function (s) { return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); };
    var all = [];
    order.forEach(function (k) { catalog[k].forEach(function (p) { all.push(p); }); });
    var results = q ? all.filter(function (p) { return norm(p.name).indexOf(norm(q)) !== -1; }).slice(0, 6).map(mapP) : [];
    // cart
    var cart = this.state.cart;
    var cartCount = cart.reduce(function (s, c) { return s + c.qty; }, 0);
    var total = cart.reduce(function (s, c) { return s + parseFloat(c.price) * c.qty; }, 0);
    var catName = { it: t.it, game: t.game, bag: t.bag, watch: t.watch, phone: t.phone };
    var cartItems = cart.map(function (c) {
      var k = c.id.split('-')[0];
      return { name: c.name, qty: c.qty, img: c.img, mark: c.mark, hasImg: !!c.img, noImg: !c.img, line: (parseFloat(c.price) * c.qty).toFixed(2),
        unit: parseFloat(c.price).toFixed(2), meta: (catName[k] || '') + ' · Testé & garanti 1 an · Réf : CF-' + c.id.toUpperCase(),
        inc: function () { self.setQty(c.id, 1); }, dec: function () { self.setQty(c.id, -1); }, remove: function () { self.setQty(c.id, -c.qty); } };
    });
    var megaTabs = order.map(function (k) {
      var on = self.state.mega === k;
      return { label: t[k], cls: 'cf-nl' + (on ? ' is-on' : ''), pick: function () { if (self.state.mega !== k) self.setState({ mega: k }); },
        go: function () { self.setState({ mega: k }); self.go('home', 'cf-row-' + k); },
        img: { it: I.macbook, game: I.sw, bag: I.ysl, watch: I.cartier, phone: I.ip18pm }[k],
        rowStyle: 'display: flex; justify-content: space-between; align-items: center; height: 48px; padding: 0 14px; border: 0; border-radius: 12px; font-size: 15px; font-weight: 500; text-align: left; cursor: pointer; ' + (on ? 'background: #13143A; color: #FFFFFF;' : 'background: transparent; color: #13143A;') };
    });
    var mk = meta[this.state.mega] ? this.state.mega : 'phone', mm = meta[mk], mcat = catalog[mk], mp = mcat[mm.promo];
    var mega = { label: t[mk], count: mcat.length + ' ' + t.count, brands: mm.brands, items: mcat.filter(function (p, i) { return i !== mm.promo; }).slice(0, 3).map(mapP),
      promoTag: mm.tag, promoName: mp.name, promoPrice: mp.price, promoImg: mp.img || I.sw };
    var openInfo = (function () {
      var d; try { d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Zurich' })); } catch (e) { d = new Date(); }
      var dow = d.getDay(), m = d.getHours() * 60 + d.getMinutes();
      var close = dow >= 1 && dow <= 5 ? 19 * 60 : (dow === 6 ? 18 * 60 : 0);
      var open = close && m >= 570 && m < close;
      return { dow: dow, label: open ? 'Ouvert maintenant · ferme à ' + (close / 60) + ':00' : 'Fermé maintenant · ouvre à 9:30',
        dot: 'width: 8px; height: 8px; border-radius: 50%; background: ' + (open ? '#1E9E57' : '#B33038') + '; box-shadow: 0 0 0 4px ' + (open ? 'rgba(30,158,87,.18)' : 'rgba(179,48,56,.18)'),
        chip: 'display: inline-flex; align-items: center; gap: 10px; height: 40px; padding: 0 16px; border-radius: 999px; border: 1px solid #E2E2EA; font-size: 14px; font-weight: 600; color: #13143A; background: #FFFFFF' };
    })();
    // ---------- shop page ----------
    var sk = this.state.shopKey || '', ssub = this.state.shopSub || '', ssort = this.state.shopSort || 'pop';
    var pool = sk ? catalog[sk].slice() : order.reduce(function (a, k) { return a.concat(catalog[k]); }, []);
    var sbObj = sk && ssub ? findSub(sk, ssub) : null;
    var items = pool.filter(function (p) { return subMatch(p, sbObj); });
    if (ssort === 'asc') items.sort(function (a, b) { return parseFloat(a.price) - parseFloat(b.price); });
    if (ssort === 'desc') items.sort(function (a, b) { return parseFloat(b.price) - parseFloat(a.price); });
    var chip = function (on) { return 'display: inline-flex; align-items: center; gap: 8px; height: 42px; padding: 0 16px; border-radius: 999px; font-size: 14px; font-weight: 600; cursor: pointer; white-space: nowrap; transition: all .2s; ' + (on ? 'background: #13143A; color: #FFFFFF; border: 1px solid #13143A;' : 'background: #FFFFFF; color: #13143A; border: 1px solid #E2E2EA;'); };
    var shopV = {
      title: sk ? t[sk] : 'Boutique', kicker: sk ? 'BOUTIQUE · ' + t[sk].toUpperCase() : 'BOUTIQUE CASHFIVE',
      sub: ssub ? ssub : (sk ? megaSubs[sk] : 'Tous nos produits testés, vérifiés et garantis, prêts pour leur prochain propriétaire.'),
      count: items.length + (items.length > 1 ? ' articles' : ' article'),
      items: items.map(mapP), empty: items.length === 0, notEmpty: items.length > 0,
      cats: [{ k: '', label: 'Tout' }].concat(order.map(function (k) { return { k: k, label: t[k] }; })).map(function (c) { var on = sk === c.k; return { label: c.label, style: chip(on), pick: function () { self.setState({ shopKey: c.k, shopSub: '' }); } }; }),
      hasSubs: !!sk,
      subs: sk ? [{ label: 'Tout' }].concat(SUBS[sk].reduce(function (a, g) { return a.concat(g.subs); }, [])).map(function (sb) {
        var all = sb.label === 'Tout', on = all ? !ssub : ssub === sb.label;
        var n = all ? catalog[sk].length : catalog[sk].filter(function (p) { return subMatch(p, sb); }).length;
        return { label: sb.label, n: n, style: chip(on).replace('height: 42px', 'height: 38px').replace('font-size: 14px', 'font-size: 13.5px'), pick: function () { self.setState({ shopSub: all ? '' : sb.label }); } };
      }) : [],
      sorts: [['pop', 'Pertinence'], ['asc', 'Prix croissant'], ['desc', 'Prix décroissant']].map(function (o) { var on = ssort === o[0]; return { label: o[1], style: 'border: 0; background: none; padding: 6px 2px; font-size: 13.5px; cursor: pointer; ' + (on ? 'color: #13143A; font-weight: 700; box-shadow: inset 0 -2px 0 #B33038;' : 'color: #6B6C85; font-weight: 500;'), pick: function () { self.setState({ shopSort: o[0] }); } }; }),
      reset: function () { self.setState({ shopSub: '' }); }
    };
    var stats = [
      { v: '2000+', l: t.s1, icon: 'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8' },
      { v: '500+', l: t.s2, icon: 'M12 21s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.6-7 10-7 10z' },
      { v: '1 an', l: t.s3, icon: 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6zM9 12l2 2 4-4' },
      { v: '2', l: t.s4, icon: 'M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 7v5' }
    ].map(function (s, i) { return { v: s.v, l: s.l, icon: s.icon, style: 'display: flex; gap: 16px; align-items: center; padding: 24px 28px;' + (i ? ' border-left: 1px solid #F0F0F5;' : '') }; });
    var langs = { fr: 'FR', en: 'EN', de: 'DE', sq: 'SQ' };
    var lo = function (code) { var on = L === code; return 'width: 100%; display: flex; align-items: center; gap: 12px; height: 46px; padding: 0 12px; border: 0; border-radius: 10px; font-size: 15px; text-align: left; cursor: pointer; ' + (on ? 'background: #FBEDEE; color: ' + accent + '; font-weight: 600;' : 'background: transparent; color: #13143A; font-weight: 500;'); };
    var lp = function (code) { var on = L === code; return 'height: 64px; border-radius: 16px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; font-size: 12.5px; font-weight: 700; cursor: pointer; transition: all .2s ease; ' + (on ? 'background: #13143A; color: #FFFFFF; border: 1.5px solid #13143A; box-shadow: 0 12px 24px -14px rgba(19,20,58,.6);' : 'background: #FFFFFF; color: #13143A; border: 1px solid #E2E2EA;'); };
    var setL = function (code) { return function () { self.setState({ lang: code }); }; };
    var condDefs = [{ id: 'neuf', label: 'Comme neuf' }, { id: 'tbe', label: 'Très bon' }, { id: 'bon', label: 'Bon' }];
    var conditions = condDefs.map(function (c) {
      var on = self.state.cond === c.id;
      return { label: c.label, pressed: on ? 'true' : 'false', pick: function () { self.setState({ cond: c.id }); },
        style: 'height: 46px; border-radius: 10px; font-size: 13.5px; font-weight: 500; cursor: pointer; ' + (on ? 'background: #13143A; color: #FFFFFF; border: 1px solid #13143A;' : 'background: #FFFFFF; color: #13143A; border: 1px solid #E2E2EA;') };
    });
    var faqDefs = [
      { q: 'Dans quel état sont les produits d’occasion ?', a: 'Chaque article est testé et classé selon son état : comme neuf, très bon état ou bon état. Nous effectuons un diagnostic complet — batterie, écran, connecteurs.' },
      { q: 'Quelle garantie offrez-vous ?', a: 'Tous nos produits sont garantis 1 an. Les réparations sont garanties 3 mois. Un défaut couvert est réparé ou remplacé gratuitement.' },
      { q: 'Comment vendre mon appareil chez CashFive ?', a: 'Apportez-le dans l’une de nos boutiques. Nos techniciens l’évaluent en 10 à 15 minutes. Si vous acceptez l’offre, vous êtes payé immédiatement en espèces ou par virement bancaire.' },
      { q: 'Livrez-vous en Suisse ?', a: 'Oui, livraison dans toute la Suisse par La Poste en 1 à 2 jours. Commandes passées avant 14h expédiées le jour même. Retrait gratuit dans nos boutiques à Genève.' },
      { q: 'Où se trouvent vos magasins ?', a: 'CashFive Plainpalais, Rue Dancet 8, 1205 Genève, et CashFive Cornavin, Rue de Lausanne 30, 1201 Genève. Ouvert du lundi au vendredi de 9h30 à 19h00 et le samedi de 9h30 à 18h00.' }
    ];
    var faqs = faqDefs.map(function (f, i) {
      var open = self.state.faq === i;
      return { q: f.q, a: f.a, open: open, n: '0' + (i + 1), toggle: function () { self.setState({ faq: open ? -1 : i }); },
        cardStyle: 'border-radius: 20px; overflow: hidden; transition: background .35s ease, color .35s ease, box-shadow .35s ease; ' + (open ? 'background: #13143A; color: #FFFFFF; box-shadow: 0 30px 60px -30px rgba(19,20,58,.55); border: 1px solid #13143A;' : 'background: #FFFFFF; color: #13143A; border: 1px solid #ECECF2;'),
        numStyle: 'flex: none; width: 46px; height: 46px; border-radius: 12px; display: inline-flex; align-items: center; justify-content: center; font-family: Inter Tight, sans-serif; font-size: 14px; font-weight: 600; ' + (open ? 'background: rgba(255,255,255,0.1); color: #B33038;' : 'background: #F4F4F8; color: #6B6C85;'),
        iconStyle: 'flex: none; width: 42px; height: 42px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 22px; font-weight: 400; transition: transform .35s cubic-bezier(.2,.7,.2,1), background .25s ease; ' + (open ? 'background: ' + accent + '; color: #FFFFFF; transform: rotate(135deg);' : 'background: #F4F4F8; color: #13143A;') };
    });
    var values = [
      { title: 'Qualité suisse & confiance', desc: 'Réparations et vérifications réalisées avec soin et précision, selon des standards élevés de fiabilité, de sécurité et de satisfaction.', icon: 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6zM9 12l2 2 4-4', dark: true },
      { title: 'Économies & durabilité', desc: 'Réparer et entretenir vos appareils prolonge leur durée de vie tout en réduisant vos coûts.', icon: 'M5 19c0-8 5-13 14-14-1 9-6 14-14 14zM5 19l7-7' },
      { title: 'Tarification claire & transparente', desc: 'Réparation téléphone et ordinateur, installation de logiciels, transfert de données, trottinettes, vérification luxe — sans frais cachés.', icon: 'M3 12V4h8l10 10-8 8zM7.5 7.5h.01' },
      { title: 'Service rapide & local', desc: 'Des réparations rapides dans nos boutiques genevoises, et la livraison de certains produits.', icon: 'M13 2L4 14h7l-1 8 9-12h-7z' }
    ].map(function (v, i) {
      var d = !!v.dark;
      return { title: v.title, desc: v.desc, icon: v.icon, n: '0' + (i + 1),
        cardStyle: 'position: relative; overflow: hidden; border-radius: 24px; padding: 30px; min-height: 340px; box-sizing: border-box; display: flex; flex-direction: column; justify-content: flex-start; gap: 72px; ' + (d ? 'background: #13143A; color: #FFFFFF; border: 1px solid #13143A;' : 'background: #FFFFFF; color: #13143A; border: 1px solid #ECECF2;'),
        markStyle: 'position: absolute; right: -40px; bottom: -46px; width: 190px; height: 180px; color: ' + (d ? 'rgba(255,255,255,0.06)' : 'rgba(19,20,58,0.04)') + ';',
        iconStyle: 'width: 56px; height: 56px; border-radius: 16px; display: inline-flex; align-items: center; justify-content: center; ' + (d ? 'background: ' + accent + '; color: #FFFFFF;' : 'background: #FBEDEE; color: ' + accent + ';'),
        numStyle: 'font-family: Inter Tight, sans-serif; font-size: 14px; font-weight: 600; color: ' + (d ? '#8F90B0' : '#B9BACB') + ';',
        descStyle: 'font-size: 15px; line-height: 1.65; color: ' + (d ? '#C9CADF' : '#5B5C76') + ';' };
    });
    var partners = [
      { name: 'AXA', img: 'assets/670c6122f951336f27f59b9482f3ab13.png', style: 'height: 84px; width: auto; max-width: 100%' },
      { name: 'InterDiscount', img: 'assets/fb40f3340713f10ce204b960f1eb6bec.png', style: 'height: 64px; width: auto; max-width: 100%' },
      { name: 'Zurich', img: 'assets/008371c6268d2ac19679472986142921.png', style: 'height: 44px; width: auto; max-width: 100%' },
      { name: 'Global Sécurité', img: 'assets/f489bb8482d09be73c89af8fef87e309.png', style: 'height: 60px; width: auto; max-width: 100%' }
    ];
    var reviews = [
      { name: 'Nikola J.', text: 'iPhone réparé alors qu’il était, selon moi, totalement foutu. Le technicien a fait un excellent travail. Rapide, efficace et hyper pro !' },
      { name: 'Benze N.', text: 'Merci à Leila et à Dardan pour les conseils et la patience ! Ils connaissent leur travail et répondent avec clarté aux questions des clients.' },
      { name: 'Michaël S.', text: 'Je suis allé installer une vitre pour mon iPhone 17 Pro. Je l’avais déjà fait pour mon iPhone 11 Pro. Service nickel, CHF 24.90 la vitre, c’est parfait.' },
      { name: 'Laila M.', text: 'Achat de confiance et rapide grâce à Dardan, je recommande les yeux fermés. Merci !' },
      { name: 'Dxvid', text: 'Super service, réparation rapide et très bon prix. Je recommande.' },
      { name: 'Ivana T.', text: 'Le responsable est très accueillant et l’atmosphère du lieu super.' }
    ].map(function (r) { return { name: r.name, text: r.text, initial: r.name.charAt(0) }; });
    var revA = reviews.slice(0, 4).concat(reviews.slice(0, 4), reviews.slice(0, 4), reviews.slice(0, 4));
    var revB = reviews.slice(2).concat(reviews.slice(2), reviews.slice(2), reviews.slice(2));
    var m1 = ['Apple', 'Samsung', 'Cartier', 'Louis Vuitton', 'Frederique Constant', 'Gucci', 'Saint Laurent', 'Tag Heuer', 'Celine', 'Nintendo'];
    return Object.assign({
      navTabs: navTabs, megaCols: megaCols, megaHead: megaHead, megaFeat: megaFeat, menuItems: menuItems, menuPrev: menuPrev, langPills: langPills,
      accent: accent, t: t, rows: rows, megaTabs: megaTabs, mega: mega, stats: stats, conditions: conditions, faqs: faqs,
      values: values, partners: partners, revA: revA, revB: revB, marquee: m1.concat(m1),
      langCode: langs[L], isFR: L === 'fr', isEN: L === 'en', isDE: L === 'de', isSQ: L === 'sq',
      flagStyle: 'display: inline-flex; width: 22px; height: 15px; border-radius: 3px; overflow: hidden; box-shadow: 0 0 0 1px rgba(19,20,58,.12)',
      loFR: lo('fr'), loEN: lo('en'), loDE: lo('de'), loSQ: lo('sq'),
      setFR: setL('fr'), setEN: setL('en'), setDE: setL('de'), setSQ: setL('sq'),
      isProduct: this.state.view === 'product', pd: pd, pdQty: this.state.pdQty || 1,
      pdInc: function () { self.setState({ pdQty: (self.state.pdQty || 1) + 1 }); },
      pdDec: function () { self.setState({ pdQty: Math.max(1, (self.state.pdQty || 1) - 1) }); },
      pdAdd: function () { var n = self.state.pdQty || 1; for (var i = 0; i < n; i++) self.addToCart(praw); },
      pdBuyNow: function () { var n = self.state.pdQty || 1; for (var i = 0; i < n; i++) self.addToCart(praw); self.go('checkout'); },
      bnHome: this.state.view === 'home' ? 'is-on' : '', bnCart: this.state.view === 'cart' ? 'is-on' : '',
      isShop: this.state.view === 'shop', shopV: shopV, openAllShop: function () { self.openShop('', ''); },
      isHome: this.state.view === 'home', isCart: this.state.view === 'cart', isCheckout: this.state.view === 'checkout', isDone: this.state.view === 'done',
      goHome: function (e) { if (e && e.preventDefault) e.preventDefault(); self.go('home'); },
      goShop: function () { self.openShop('', ''); },
      goCart: function () { self.go('cart'); },
      goCheckout: function () { if (self.state.cart.length) self.go('checkout'); else self.go('cart'); },
      cartIsEmpty: cart.length === 0, cartHasItems: cart.length > 0,
      promoOpen: this.state.promoOpen, promoCode: this.state.promoCode, promoMsg: this.state.promoMsg, promoMsgOn: !!this.state.promoMsg,
      promoChevron: 'display: inline-block; font-size: 18px; line-height: 1; transition: transform .3s ease; transform: rotate(' + (this.state.promoOpen ? '180' : '0') + 'deg)',
      togglePromo: function () { self.setState({ promoOpen: !self.state.promoOpen }); },
      onPromo: function (e) { self.setState({ promoCode: e.target.value, promoMsg: '' }); },
      applyPromo: function () { var c = self.state.promoCode.trim(); self.setState({ promoMsg: c ? 'Le code « ' + c + ' » n’est pas valide.' : 'Veuillez saisir un code promo.' }); },
      shipOpts: [
        { id: 'plainpalais', label: 'Retrait (CashFive Plainpalais)', sub: 'Rue Dancet 8, 1205 Genève', price: 'GRATUIT', d: 'pickup' },
        { id: 'cornavin', label: 'Retrait (CashFive Cornavin)', sub: 'Rue de Lausanne 30, 1201 Genève', price: 'GRATUIT', d: 'pickup' },
        { id: 'ship', label: 'Expédition La Poste', sub: 'Livraison en 1–2 jours ouvrables', price: 'Au paiement', d: 'ship' }
      ].map(function (o) {
        var on = o.d === 'ship' ? self.state.deliver === 'ship' : (self.state.deliver === 'pickup' && self.state.store === o.id);
        return { label: o.label, sub: o.sub, price: o.price, on: on ? 'true' : 'false',
          pick: function () { if (o.d === 'ship') self.setState({ deliver: 'ship' }); else self.setState({ deliver: 'pickup', store: o.id }); },
          style: 'width: 100%; display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 14px; cursor: pointer; color: #13143A; background: #FFFFFF; border: ' + (on ? '1.5px solid #13143A' : '1px solid #ECECF2'),
          dot: 'flex: none; width: 18px; height: 18px; border-radius: 50%; box-sizing: border-box; ' + (on ? 'border: 5px solid #13143A' : 'border: 1.5px solid #B9BACB') };
      }),
      stores: [{ id: 'plainpalais', name: 'CashFive Plainpalais', addr: 'Rue Dancet 8, 1205 Genève, Suisse' }, { id: 'cornavin', name: 'CashFive Cornavin', addr: 'Rue de Lausanne 30, 1201 Genève, Suisse' }].map(function (s) {
        var on = self.state.store === s.id;
        return { name: s.name, addr: s.addr, on: on ? 'true' : 'false', pick: function () { self.setState({ store: s.id }); },
          style: 'width: 100%; display: flex; align-items: flex-start; gap: 14px; padding: 16px 18px; border-radius: 16px; cursor: pointer; color: #13143A; background: #FFFFFF; border: ' + (on ? '1.5px solid #13143A; box-shadow: 0 14px 30px -20px rgba(19,20,58,.4)' : '1px solid #ECECF2'),
          dot: 'flex: none; margin-top: 2px; width: 18px; height: 18px; border-radius: 50%; box-sizing: border-box; ' + (on ? 'border: 5px solid #13143A' : 'border: 1.5px solid #B9BACB') };
      }),
      isShip: this.state.deliver === 'ship', isPickup: this.state.deliver === 'pickup',
      setShip: function () { self.setState({ deliver: 'ship' }); }, setPickup: function () { self.setState({ deliver: 'pickup' }); },
      segShip: 'height: 50px; border-radius: 12px; display: inline-flex; align-items: center; justify-content: center; gap: 8px; font-size: 14.5px; font-weight: 600; cursor: pointer; color: #13143A; ' + (this.state.deliver === 'ship' ? 'background: #FFFFFF; border: 1.5px solid #13143A; box-shadow: 0 8px 18px -12px rgba(19,20,58,.5)' : 'background: transparent; border: 1.5px solid transparent'),
      segPickup: 'height: 50px; border-radius: 12px; display: inline-flex; align-items: center; justify-content: center; gap: 8px; font-size: 14.5px; font-weight: 600; cursor: pointer; color: #13143A; ' + (this.state.deliver === 'pickup' ? 'background: #FFFFFF; border: 1.5px solid #13143A; box-shadow: 0 8px 18px -12px rgba(19,20,58,.5)' : 'background: transparent; border: 1.5px solid transparent'),
      addrTitle: this.state.deliver === 'ship' ? 'Adresse de livraison' : 'Adresse de facturation',
      f: this.state.f,
      fs: (function () { var o = {}; ['email', 'country', 'first', 'last', 'address', 'address2', 'city', 'region', 'zip', 'phone', 'card', 'exp', 'cvc'].forEach(function (n) { var bad = !!self.state.errors[n]; o[n] = 'width: 100%; height: 52px; box-sizing: border-box; border-radius: 12px; padding: 0 14px; font-size: 15px; color: #13143A; background: #FFFFFF; outline-color: #13143A; border: ' + (bad ? '1.5px solid ' + accent + '; background: #FFF7F7' : '1px solid #D9D9E3'); }); return o; })(),
      eo: (function () { var o = {}; Object.keys(self.state.errors).forEach(function (n) { o[n] = true; }); return o; })(),
      em: this.state.errors,
      onField: function (e) { var n = e.target.name, v = e.target.value; var f = Object.assign({}, self.state.f); f[n] = v; var er = Object.assign({}, self.state.errors); delete er[n]; self.setState({ f: f, errors: er }); },
      showAddr2: this.state.addr2, hideAddr2: !this.state.addr2, addAddr2: function () { self.setState({ addr2: true }); },
      sameBilling: this.state.sameBilling, toggleSameBilling: function () { self.setState({ sameBilling: !self.state.sameBilling }); },
      shipHasAddr: this.state.f.address.trim() !== '' && /^\d{4,5}$/.test(this.state.f.zip.trim()),
      shipNeedsAddr: !(this.state.f.address.trim() !== '' && /^\d{4,5}$/.test(this.state.f.zip.trim())),
      payIsCard: this.state.pay === 'card', payIsOther: this.state.pay === 'other',
      setPayCard: function () { self.setState({ pay: 'card' }); }, setPayOther: function () { var er = Object.assign({}, self.state.errors); delete er.card; delete er.exp; delete er.cvc; self.setState({ pay: 'other', errors: er }); },
      payCardBox: this.state.pay === 'card' ? 'border: 1.5px solid #13143A; border-radius: 18px 18px 0 0' : 'border-bottom: 1px solid #ECECF2',
      payOtherBox: this.state.pay === 'other' ? 'border: 1.5px solid #13143A; border-radius: 0 0 18px 18px' : '',
      payDotCard: 'flex: none; width: 18px; height: 18px; border-radius: 50%; box-sizing: border-box; ' + (this.state.pay === 'card' ? 'border: 5px solid #13143A' : 'border: 1.5px solid #B9BACB'),
      payDotOther: 'flex: none; width: 18px; height: 18px; border-radius: 50%; box-sizing: border-box; ' + (this.state.pay === 'other' ? 'border: 5px solid #13143A' : 'border: 1.5px solid #B9BACB'),
      wantNote: this.state.wantNote, toggleNote: function () { self.setState({ wantNote: !self.state.wantNote }); },
      wantReview: this.state.wantReview, toggleReview: function () { self.setState({ wantReview: !self.state.wantReview }); },
      expressPay: function () { if (self._tt) clearTimeout(self._tt); self.setState({ toast: 'Paiement express : disponible sur le site réel (Stripe / WooPayments).' }); self._tt = setTimeout(function () { self.setState({ toast: '' }); }, 2800); },
      formErrorOn: this.state.triedSubmit && Object.keys(this.state.errors).length > 0,
      shipLineLabel: this.state.deliver === 'ship' ? 'Expédition (La Poste)' : 'Retrait (CashFive ' + (this.state.store === 'cornavin' ? 'Cornavin' : 'Plainpalais') + ')',
      shipLineValue: this.state.deliver === 'ship' ? 'Calculé à l’étape suivante' : 'GRATUIT',
      orderTotal: total.toFixed(2),
      placeOrder: function (e) {
        if (e && e.preventDefault) e.preventDefault();
        var er = self.validate();
        if (Object.keys(er).length) { self.setState({ errors: er, triedSubmit: true }); var first = document.querySelector('[name="' + Object.keys(er)[0] + '"]'); if (first) { first.scrollIntoView({ behavior: 'smooth', block: 'center' }); first.focus({ preventScroll: true }); } return; }
        var no = 'CF-' + String(Math.floor(10000 + Math.random() * 89999));
        self.setState({ done: { no: no, total: total.toFixed(2), email: self.state.f.email, ship: self.state.deliver === 'ship' ? 'La Poste (1–2 jours)' : 'Retrait ' + (self.state.store === 'cornavin' ? 'Cornavin' : 'Plainpalais'), pay: self.state.pay === 'card' ? 'Carte •••• ' + self.state.f.card.replace(/\D/g, '').slice(-4) : 'Carte (externe)' },
          cart: [], errors: {}, triedSubmit: false, f: Object.assign({}, self.state.f, { card: '', exp: '', cvc: '' }) });
        self.go('done');
      },
      orderNo: this.state.done ? this.state.done.no : '', doneTotal: this.state.done ? this.state.done.total : '', doneEmail: this.state.done ? this.state.done.email : '',
      doneShip: this.state.done ? this.state.done.ship : '', donePay: this.state.done ? this.state.done.pay : '',
      q: this.state.q,
      onSearch: function (e) { self.setState({ q: e.target.value }); },
      onSearchSubmit: function (e) { if (e && e.preventDefault) e.preventDefault(); },
      clearSearch: function () { self.setState({ q: '' }); },
      sbarOpen: !!this.state.sbar, toggleSbar: function () { self.setState({ sbar: !self.state.sbar, q: self.state.sbar ? '' : self.state.q }); },
      searchOpen: !!q, results: results, noResults: !!q && results.length === 0,
      searchCount: results.length + ' résultat' + (results.length > 1 ? 's' : '') + ' pour « ' + this.state.q.trim() + ' »',
      cartCount: cartCount, cartTotal: total.toFixed(2), cartItems: cartItems,
      cartOpen: this.state.cartOpen, ordered: this.state.ordered,
      cartEmpty: cart.length === 0 && !this.state.ordered, cartFilled: cart.length > 0 && !this.state.ordered,
      openCart: function () { self.setState({ cartOpen: true, toast: '', drawer: false }); },
      closeCart: function () { self.setState({ cartOpen: false, ordered: false }); },
      checkout: function () { self.setState({ cart: [], ordered: true }); },
      toastOn: !!this.state.toast, toast: this.state.toast,
      sold: this.state.sold, notSold: !this.state.sold,
      submitSell: function () {
        var f = self.state.sf, e = {};
        if (!f.model.trim()) e.model = 1;
        if (!f.name.trim()) e.name = 1;
        if (f.phone.replace(/\D/g, '').length < 9) e.phone = 1;
        if (Object.keys(e).length) { self.setState({ sErr: e }); return; }
        self.setState({ sold: true, sErr: {} });
      },
      resetSell: function () { self.setState({ sold: false, sf: { model: '', name: '', phone: '', price: '' }, sPhotos: [] }); },
      sf: this.state.sf, sErr: this.state.sErr, sErrModel: !!this.state.sErr.model, sErrContact: !!(this.state.sErr.name || this.state.sErr.phone),
      sfs: ['model', 'name', 'phone', 'price'].reduce(function (o, n) { o[n] = 'height: 52px; border-radius: 12px; padding: 0 14px; font-size: 15px; color: #13143A; box-sizing: border-box; width: 100%; border: ' + (self.state.sErr[n] ? '1.5px solid ' + accent + '; background: #FFF7F7' : '1px solid #E2E2EA; background: #FFFFFF'); return o; }, {}),
      onSField: function (e) { var n = e.target.name; var f = Object.assign({}, self.state.sf); f[n] = e.target.value; var er = Object.assign({}, self.state.sErr); delete er[n]; self.setState({ sf: f, sErr: er }); },
      sPhotos: this.state.sPhotos.map(function (src, i) { return { src: src, remove: function () { var a = self.state.sPhotos.slice(); a.splice(i, 1); self.setState({ sPhotos: a }); } }; }),
      sCanAdd: this.state.sPhotos.length < 5,
      onSPhotos: function (e) { var files = Array.prototype.slice.call(e.target.files || []); var a = self.state.sPhotos.slice(); files.forEach(function (fl) { if (a.length < 5) a.push(URL.createObjectURL(fl)); }); e.target.value = ''; self.setState({ sPhotos: a }); },
      openLabel: openInfo.label, openDot: openInfo.dot, openChip: openInfo.chip,
      storesList: [
        { name: 'CashFive Plainpalais', area: 'PLAINPALAIS', addr: 'Rue Dancet 8, 1205 Genève', note: 'Achat, vente, réparation', mapImg: 'assets/f9b1e0417eb5b55212770dfe70638319.webp', map: 'https://www.google.com/maps/search/?api=1&query=CashFive+Rue+Dancet+8+1205+Gen%C3%A8ve' },
        { name: 'CashFive Cornavin', area: 'CORNAVIN', addr: 'Rue de Lausanne 30, 1201 Genève', note: 'À deux pas de la gare Cornavin', mapImg: 'assets/8f48b58a45eb33cb73f4e982a774b9a8.webp', map: 'https://www.google.com/maps/search/?api=1&query=CashFive+Rue+de+Lausanne+30+1201+Gen%C3%A8ve' }
      ],
      hoursRows: [['Lundi – Vendredi', '9:30 – 19:00', [1,2,3,4,5]], ['Samedi', '9:30 – 18:00', [6]], ['Dimanche', 'Fermé', [0]]].map(function (r) { var on = r[2].indexOf(openInfo.dow) !== -1; return { day: r[0], time: r[1], style: 'display: flex; justify-content: space-between; gap: 12px; padding: 12px 14px; border-radius: 12px; font-size: 14.5px; ' + (on ? 'background: rgba(255,255,255,.1); color: #FFFFFF;' : 'color: #C9CADF;') }; }),
      cmpRows: [
        { label: 'Paiement', us: 'Immédiat, en espèces ou virement', them: 'Après négociation' },
        { label: 'Délai', us: '10–15 minutes', them: 'Plusieurs jours ou semaines' },
        { label: 'Rencontrer des inconnus', us: 'Non, en magasin', them: 'Oui' },
        { label: 'Risque d’arnaque', us: 'Aucun', them: 'Faux paiements, no-shows' },
        { label: 'Annonce, photos, messages', us: 'On s’occupe de tout', them: 'À votre charge' }
      ],
      drawerSell: function (e) { if (e && e.preventDefault) e.preventDefault(); self.go('home', 'sell'); },
      drawerRepair: function (e) { if (e && e.preventDefault) e.preventDefault(); self.go('home', 'repair'); },
      drawerFaq: function (e) { if (e && e.preventDefault) e.preventDefault(); self.go('home', 'faq'); },
      drawerStores: function (e) { if (e && e.preventDefault) e.preventDefault(); self.go('home', 'stores'); },
      lpFR: lp('fr'), lpEN: lp('en'), lpDE: lp('de'), lpSQ: lp('sq'),
      drawerOpen: this.state.drawer,
      openDrawer: function () { self.setState({ drawer: true }); },
      closeDrawer: function () { self.setState({ drawer: false }); },
      repairOpen: repairVals.repairOpen
    }, repairVals);
  }
}

;(function(){
  var props = {"accent": "#B33038", "motion": true};
  function boot(){ window.__cf = DCMount(Component, document.getElementById("dc-tpl").content, document.getElementById("app"), props); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
