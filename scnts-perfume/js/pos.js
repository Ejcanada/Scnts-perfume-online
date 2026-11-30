// pos.js - Point of Sale for employees and admin (v2: pictures, cash change, review + receipt, mobile order sheet)

var allProducts = [];
var sale = {};          // product id -> quantity
var custom = {};        // product id -> the staff's own selling price (only when different from the list price)
var livePromos = [];    // promos that are running now
var chosen = [];        // promo ids the staff ticked
var quote = null;       // price from the server: own prices + promos
var quoteSeq = 0;
var isReseller = false; // employee = reseller: own shop prices and a fixed company price they cannot go under
var payment = "cash";
var payMethods = [];    // GCash / MariBank / GoTyme accounts the admin turned on
var EWALLETS = ["gcash", "maribank", "gotyme"];
var category = "";
var sortBy = "featured";
var me = null;
var lastKpi = {};

// ---------------------------------------------------------------
// Pictures: use the product's own image, else find one by its name
// ---------------------------------------------------------------
var IMG_FILES = ["212-sexy-men","aqua-di-gio","ariana-grande-cloud","attar-swiss-ara","aventus","axe-dark-temptation","baccarat-rouge","bare-vanilla","black-opium","bombshell-gold","burberry-men","burberry-weekend","bvlgari-aqua","bvlgari-extreme","bvlgari-man","chanel-bleu","channel-chance","channel-n5","cherry-red","chloe-original","chocolate-scent","ck-eternity-men","ck-one","clinique-happy-her","clinique-happy-him","cool-water-for-men","cool-water-for-women","cucumber-melon-v2","dark-kiss","delina-scent","dior-farenheit","dior-poison","dior-sauvage","drakkar-noir","eclat-men","ellis-scent","ferrari-black","good-girl","gucci-rush","incanto-shine","invictus","iris-spring","jo-malone-nectarine","lacoste-black","lacoste-blue","lacoste-pink","lacoste-red","lacoste-white","lanvin-eclat","le-labo-santal-33","meow-katty-perry","miss-dior","mont-blanc-legend","omnia-amethyst","omnia-crystaline","paris-hilton","pink-chiffon","polo-black","prady-candy","pure-seduction","rodriguez","romantic-wish","scandalous","selena-gomez","so-in-love","strawberry-champagne","stronger-with-you","sweet-like-candy","valaya","velvet-petals","versace-dylan-purple","versace-eros-flame","versace-eros","ysl-libre"];
var IMG_FILL = { "for": 1, "the": 1, "de": 1, "eau": 1, "parfum": 1, "perfume": 1, "edp": 1, "edt": 1, "by": 1, "ml": 1, "spray": 1, "of": 1, "and": 1 };

function words(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(function (w) { return w && !IMG_FILL[w]; });
}

function near(a, b) {                       // same word, or one letter off (chanel / channel)
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  var i = 0, j = 0, miss = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++miss > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return miss + (a.length - i) + (b.length - j) <= 1;
}

var imgCache = {};
function matchImage(p) {
  if (imgCache[p.id] !== undefined) return imgCache[p.id];
  var have = words(p.brand + " " + p.name);
  var best = null, bestScore = 0;
  IMG_FILES.forEach(function (f) {
    var ft = f.split("-");
    var hit = ft.filter(function (t) { return have.some(function (h) { return near(h, t); }); }).length;
    var score = hit / ft.length;
    if (score > bestScore || (score === bestScore && best && ft.length > best.split("-").length)) { best = f; bestScore = score; }
  });
  imgCache[p.id] = bestScore >= 0.6 ? "images/products/" + best + ".jpg" : null;
  return imgCache[p.id];
}

function hashOf(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }

function initials(name) {
  var w = words(name);
  return (w.length > 1 ? w[0].charAt(0) + w[1].charAt(0) : (w[0] || "S").slice(0, 2)).toUpperCase();
}

var BOTTLE = '<svg viewBox="0 0 48 64" aria-hidden="true"><rect x="18" y="2" width="12" height="9" rx="2" fill="currentColor" opacity=".9"/><rect x="21" y="11" width="6" height="6" fill="currentColor" opacity=".7"/><rect x="7" y="17" width="34" height="43" rx="10" fill="currentColor" opacity=".18" stroke="currentColor" stroke-width="2"/><rect x="13" y="25" width="8" height="24" rx="4" fill="#fff" opacity=".45"/></svg>';

// a picture box: wine-colored bottle while loading or if no picture works, the photo on top once it loads
function pv(p) {
  var list = [];
  if (p.image_url) list.push(p.image_url);
  var m = matchImage(p);
  if (m && list.indexOf(m) === -1) list.push(m);
  var hue = [335, 15, 42, 285, 195][hashOf(p.name) % 5];
  return '<span class="pv"><span class="ph" style="--h:' + hue + '">' + BOTTLE + "<b>" + esc(initials(p.name)) + "</b></span>" +
    (list.length ? '<img src="' + esc(list[0]) + '"' + (list[1] ? ' data-alt="' + esc(list[1]) + '"' : "") + ' alt="' + esc(p.name) + '" loading="lazy" decoding="async">' : "") + "</span>";
}

document.addEventListener("error", function (e) {
  var t = e.target;
  if (!t || t.tagName !== "IMG" || !t.closest(".pv")) return;
  if (t.dataset.alt) { t.src = t.dataset.alt; delete t.dataset.alt; } else { t.style.display = "none"; }
}, true);
document.addEventListener("load", function (e) {
  var t = e.target;
  if (t && t.tagName === "IMG" && t.closest(".pv")) t.closest(".pv").classList.add("ok");
}, true);

// ---------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------
function productById(id) {
  return allProducts.find(function (p) { return p.id === id; });
}

function leftOf(p) { return p.stock - (sale[p.id] || 0); }

function visibleProducts() {
  var q = document.getElementById("search").value.trim().toLowerCase();
  var parts = q ? q.split(/\s+/) : [];
  var list = allProducts.filter(function (p) {
    if (category === "low") { if (p.stock > 5) return false; }
    else if (category && p.category !== category) return false;
    if (!parts.length) return true;
    var hay = (p.name + " " + (p.brand || "")).toLowerCase();
    return parts.every(function (w) { return hay.indexOf(w) !== -1; });
  });
  if (sortBy === "az") list.sort(function (a, b) { return a.name.localeCompare(b.name); });
  else if (sortBy === "low") list.sort(function (a, b) { return Number(a.price) - Number(b.price); });
  else if (sortBy === "high") list.sort(function (a, b) { return Number(b.price) - Number(a.price); });
  else if (sortBy === "stock") list.sort(function (a, b) { return a.stock - b.stock; });
  return list;
}

function drawChips() {
  var n = function (f) { return allProducts.filter(f).length; };
  var defs = [["", "All", allProducts.length], ["men", "For him", n(function (p) { return p.category === "men"; })], ["women", "For her", n(function (p) { return p.category === "women"; })]];
  var uni = n(function (p) { return p.category !== "men" && p.category !== "women"; });
  if (uni) defs.push(["unisex", "Unisex", uni]);
  defs.push(["low", "Low stock", n(function (p) { return p.stock <= 5; })]);
  document.getElementById("chips").innerHTML = defs.map(function (d) {
    return '<button type="button" class="pchip' + (category === d[0] ? " active" : "") + (d[0] === "low" ? " warn" : "") + '" data-cat="' + d[0] + '">' + d[1] + "<em>" + d[2] + "</em></button>";
  }).join("");
}

function tileHTML(p) {
  var cat = p.category === "men" ? "Him" : p.category === "women" ? "Her" : "Unisex";
  return '<button type="button" class="pcard" data-id="' + p.id + '">' +
    '<span class="pc-media">' + pv(p) + '<span class="pc-cat">' + cat + '</span><span class="pc-badge"></span><span class="pc-add">+ Add</span><span class="pc-ribbon">Sold out</span></span>' +
    '<span class="pc-info"><span class="pc-brand">' + esc((p.brand || "SCNTS") + (p.size_ml ? " · " + p.size_ml + " ml" : "")) + "</span>" +
    '<span class="pc-name">' + esc(p.name) + "</span>" +
    '<span class="pc-row"><span class="pc-price"></span><span class="pc-stock"></span></span></span></button>';
}

function drawTiles() {
  var box = document.getElementById("tiles");
  var list = visibleProducts();
  if (!list.length) { box.innerHTML = '<p class="empty big">No perfume found. Try another name.</p>'; return; }
  box.innerHTML = list.map(tileHTML).join("");
  Array.prototype.forEach.call(box.querySelectorAll(".pcard"), function (el, i) { el.style.setProperty("--n", i); });
  updateTiles();
}

// only touch the parts that change, so the pictures do not blink when you add something
function updateTiles() {
  Array.prototype.forEach.call(document.querySelectorAll("#tiles .pcard"), function (el) {
    var p = productById(Number(el.dataset.id));
    if (!p) return;
    var left = leftOf(p), inCart = sale[p.id] || 0;
    el.disabled = left <= 0;
    el.classList.toggle("out", p.stock <= 0);
    el.classList.toggle("in", inCart > 0);
    el.querySelector(".pc-badge").textContent = inCart || "";
    el.querySelector(".pc-price").textContent = money(p.price);
    var st = el.querySelector(".pc-stock");
    st.className = "pc-stock" + (p.stock <= 0 ? " out" : p.stock <= 5 ? " low" : "");
    st.textContent = p.stock <= 0 ? "Sold out" : p.stock <= 5 ? "Only " + left + " left" : left + " in stock";
  });
}

function addToSale(id) {
  var p = productById(id);
  if (!p) return false;
  if (p.stock <= 0) { toast("Sold out"); return false; }
  if ((sale[id] || 0) + 1 > p.stock) { toast("Only " + p.stock + " in stock"); return false; }
  sale[id] = (sale[id] || 0) + 1;
  hideMsg("cart-msg");
  drawSale();
  var tile = document.querySelector('#tiles .pcard[data-id="' + id + '"]');
  if (tile) { tile.classList.remove("pop"); void tile.offsetWidth; tile.classList.add("pop"); }
  ["cart-count", "mb-count"].forEach(function (x) { var n = document.getElementById(x); n.classList.remove("bump"); void n.offsetWidth; n.classList.add("bump"); });
  return true;
}

// ---------------------------------------------------------------
// Order panel
// ---------------------------------------------------------------
function unitPrice(p) {
  return custom[p.id] !== undefined ? custom[p.id] : Number(p.price);
}

function saleTotal() {
  var total = 0;
  Object.keys(sale).forEach(function (id) { total += unitPrice(productById(Number(id))) * sale[id]; });
  return total;
}

function itemCount() {
  var n = 0;
  Object.keys(sale).forEach(function (id) { n += sale[id]; });
  return n;
}

var X_ICO = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
var EMPTY_CART = '<div class="cart-empty"><div class="ce-ico">' + BOTTLE + '</div><b>Your order is empty</b><span>Tap a perfume to add it.</span></div>';

function drawSale() {
  var ids = Object.keys(sale);
  var box = document.getElementById("sale-lines");
  if (!ids.length) {
    box.innerHTML = EMPTY_CART;
  } else {
    box.innerHTML = ids.map(function (id) {
      var p = productById(Number(id));
      var isCustom = custom[p.id] !== undefined;
      return '<div class="cl"><span class="cl-img">' + pv(p) + "</span>" +
        '<div class="cl-main"><div class="cl-top"><b class="cl-name">' + esc(p.name) + '</b><button type="button" class="cl-x" data-act="remove" data-id="' + id + '" aria-label="Remove ' + esc(p.name) + '">' + X_ICO + "</button></div>" +
        '<span class="cl-meta">' + esc((p.brand || "SCNTS") + (p.size_ml ? " · " + p.size_ml + " ml" : "")) + "</span>" +
        '<div class="cl-bottom"><span class="price-edit"><i>₱</i><input type="number" inputmode="decimal" min="' + (isReseller && p.company_price ? p.company_price : 1) + '" step="0.01" data-price="' + id + '" value="' + unitPrice(p) + '" aria-label="Selling price of ' + esc(p.name) + '">' +
        (isCustom ? '<span class="was">' + money(p.price) + '</span><button type="button" class="reset" data-reset="' + id + '">reset</button>' : "") + "</span>" +
        '<span class="stp"><button type="button" data-act="minus" data-id="' + id + '" aria-label="One less">−</button><b>' + sale[id] + '</b><button type="button" data-act="plus" data-id="' + id + '" aria-label="One more">+</button></span></div>' +
        '<span class="line-off" data-off="' + id + '"></span></div></div>';
    }).join("");
  }
  drawPromoPick();
  document.getElementById("record-btn").disabled = !ids.length;
  var n = itemCount();
  document.getElementById("cart-count").textContent = n;
  document.getElementById("mb-count").textContent = n;
  document.getElementById("m-bar").hidden = !n;
  if (!n) setSheet(false);
  updateTiles();
  refreshQuote();
}

function drawPromoPick() {
  var box = document.getElementById("promo-pick");
  var wrap = document.getElementById("promo-wrap");
  wrap.style.display = livePromos.length && Object.keys(sale).length ? "" : "none";
  box.innerHTML = livePromos.map(function (p) {
    var on = chosen.indexOf(p.id) !== -1;
    return '<label class="pk' + (on ? " on" : "") + '"><input type="checkbox" data-promo="' + p.id + '"' + (on ? " checked" : "") + '><i></i>' +
      "<span><strong>" + esc(p.name) + "</strong><small>" + esc(promoText(p)) + "</small></span></label>";
  }).join("");
}

// ask the server for the price, so the staff sees exactly what will be saved
async function refreshQuote() {
  var ids = Object.keys(sale);
  var seq = ++quoteSeq;
  if (!ids.length) { quote = null; drawTotals(); return; }
  drawTotals();                       // show a quick local total while we wait
  try {
    var q = await api("/pos/quote", "POST", { items: saleItems(), promo_ids: chosen });
    if (seq !== quoteSeq) return;     // an older answer, ignore
    quote = q;
  } catch (err) {
    if (seq !== quoteSeq) return;
    quote = null;
    showMsg("cart-msg", err.message, "error");
  }
  drawTotals();
}

function saleItems() {
  return Object.keys(sale).map(function (id) {
    var it = { product_id: Number(id), quantity: sale[id] };
    if (custom[id] !== undefined) it.price = custom[id];
    return it;
  });
}

function currentTotal() { return quote ? Number(quote.total) : saleTotal(); }

function drawTotals() {
  setTimeout(drawPayShow, 0);
  var total = currentTotal();
  var el = document.getElementById("sale-total");
  var bd = document.getElementById("breakdown");
  el.textContent = money(total);
  document.getElementById("mb-total").textContent = money(total);
  document.getElementById("charge-label").textContent = Object.keys(sale).length ? "Charge " + money(total) : "Charge";
  Array.prototype.forEach.call(document.querySelectorAll("[data-off]"), function (n) { n.textContent = ""; });
  drawCash();
  if (!quote) { bd.innerHTML = ""; return; }
  var rows = "";
  if (quote.promos.length || quote.price_adjust !== 0 || (isReseller && quote.profit !== undefined)) {
    rows += '<div class="row"><span>List price</span><span>' + money(quote.list_total) + "</span></div>";
    if (quote.price_adjust !== 0) {
      rows += '<div class="row ' + (quote.price_adjust < 0 ? "minus" : "plus") + '"><span>Your own prices</span><span>' +
        (quote.price_adjust < 0 ? "−" : "+") + money(Math.abs(quote.price_adjust)) + "</span></div>";
    }
    quote.promos.forEach(function (a) {
      rows += '<div class="row minus"><span>' + esc(a.name) + "</span><span>−" + money(a.discount) + "</span></div>";
    });
  }
  if (isReseller && quote.profit !== undefined) {
    rows += '<div class="row"><span>Company price</span><span>' + money(quote.company_total) + "</span></div>" +
      '<div class="row earn"><span>Your earnings on this sale</span><span>' + money(quote.profit) + "</span></div>";
  }
  chosen.forEach(function (id) {
    var p = livePromos.find(function (x) { return x.id === id; });
    if (p && !quote.promos.some(function (a) { return a.promo_id === id; })) {
      rows += '<div class="row"><span>' + esc(p.name) + "</span><span>not used yet</span></div>";
    }
  });
  bd.innerHTML = rows;
  quote.lines.forEach(function (l) {
    var n = document.querySelector('[data-off="' + l.product_id + '"]');
    if (n && l.discount > 0) n.textContent = "promo −" + money(l.discount);
    else if (n && l.custom) n.textContent = "own price (no promo)";
  });
}

// ---------------------------------------------------------------
// Cash: received amount + change
// ---------------------------------------------------------------
function cashReceived() {
  var v = parseFloat(document.getElementById("cash-in").value);
  return isNaN(v) ? null : Math.round(v * 100) / 100;
}

function drawCash() {
  var box = document.getElementById("cash-box");
  var has = Object.keys(sale).length > 0;
  box.hidden = !(payment === "cash" && has);
  if (box.hidden) return;
  var total = currentTotal();
  var opts = [total];
  [100, 500, 1000].forEach(function (s) { var v = Math.ceil(total / s) * s; if (v > total && opts.indexOf(v) === -1) opts.push(v); });
  if (opts.indexOf(2000) === -1 && total < 2000) opts.push(2000);
  opts = opts.slice(0, 4);
  document.getElementById("cash-quick").innerHTML = opts.map(function (v, i) {
    return '<button type="button" data-cash="' + v.toFixed(2) + '">' + (i === 0 ? "Exact" : money(v).replace(".00", "")) + "</button>";
  }).join("");
  var got = cashReceived();
  var out = document.getElementById("cash-change");
  if (got === null) { out.className = "cash-change"; out.innerHTML = "<span>Enter the cash to see the change</span>"; return; }
  var diff = Math.round((got - total) * 100) / 100;
  if (diff >= 0) { out.className = "cash-change ok"; out.innerHTML = "<span>Change to give</span><b>" + money(diff) + "</b>"; }
  else { out.className = "cash-change short"; out.innerHTML = "<span>Still short</span><b>" + money(-diff) + "</b>"; }
}

// e-wallet screen: shows the shop account so the customer can scan and send the money
function drawPayShow() {
  var box = document.getElementById("pay-show");
  if (!box) return;
  if (EWALLETS.indexOf(payment) === -1 || !Object.keys(sale).length) { box.innerHTML = ""; return; }
  var amount = currentTotal();
  var acct = payMethods.find(function (m) { return m.method === payment; });
  if (!acct) {
    box.innerHTML = '<p class="pay-note warn">' + esc(payBrand(payment).label) + " is not set up yet. The admin can add the account in Payments.</p>";
    return;
  }
  var keep = document.getElementById("pay-ref") ? document.getElementById("pay-ref").value : "";
  box.innerHTML = payPanel(acct, amount) +
    '<label for="pay-ref" class="lbl">Reference number from the customer\'s receipt</label><input id="pay-ref" maxlength="40" placeholder="Type it after the customer sends" value="' + esc(keep) + '">';
}

// ---------------------------------------------------------------
// Today: numbers, payment mix and the sales list
// ---------------------------------------------------------------
var MIX = [["cash", "Cash", "#e8b84b"], ["gcash", "GCash", "#3b82ff"], ["maribank", "MariBank", "#9b6bff"], ["gotyme", "GoTyme", "#20d0bf"], ["card", "Card", "#ff7aa8"], ["other", "Other", "#a89aa2"]];

var K_ICO = {
  money: '<svg viewBox="0 0 24 24"><path d="M3 17l5.5-5.5 4 4L21 7"/><path d="M15 7h6v6"/></svg>',
  receipt: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>',
  bottle: '<svg viewBox="0 0 24 24"><path d="M9.5 3h5v3h-5z"/><path d="M7 6h10l1.5 4v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9z"/></svg>',
  avg: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>'
};

function countUp(el, to, asMoney, key) {
  var from = lastKpi[key] || 0;
  lastKpi[key] = to;
  var fmt = function (v) { return asMoney ? money(v) : String(Math.round(v)); };
  if (from === to || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { el.textContent = fmt(to); return; }
  var t0 = performance.now();
  (function step(t) {
    var k = Math.min(1, (t - t0) / 700);
    el.textContent = fmt(from + (to - from) * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  })(t0);
}

function drawKpis(s) {
  var avg = s.sales_count ? s.total / s.sales_count : 0;
  var box = document.getElementById("kpis");
  if (!box.dataset.built) {
    var card = function (cls, ico, label, id, sub) {
      return '<div class="kpi ' + cls + '"><span class="k-ico">' + K_ICO[ico] + '</span><span class="k-l">' + label + '</span><span class="k-n" id="' + id + '">0</span><small>' + sub + "</small></div>";
    };
    box.innerHTML = card("lead", "money", "Money today", "k-total", "All payments together") +
      card("", "receipt", "Sales", "k-sales", "Recorded today") +
      card("", "bottle", "Perfumes sold", "k-items", "Bottles out the door") +
      card("", "avg", "Average sale", "k-avg", "Per customer") +
      '<div class="kpi mix" id="k-mix"></div>';
    box.dataset.built = "1";
  }
  countUp(document.getElementById("k-total"), Number(s.total), true, "total");
  countUp(document.getElementById("k-sales"), Number(s.sales_count), false, "sales");
  countUp(document.getElementById("k-items"), Number(s.items_sold), false, "items");
  countUp(document.getElementById("k-avg"), avg, true, "avg");

  var total = Number(s.total) || 0;
  var parts = MIX.map(function (m) { return { key: m[0], label: m[1], color: m[2], v: Number((s.by_payment || {})[m[0]] || 0) }; })
    .filter(function (p) { return p.v > 0; });
  var mix = document.getElementById("k-mix");
  if (!parts.length || !total) {
    mix.innerHTML = '<span class="k-l">How customers paid</span><span class="mix-empty">No sales yet today. The first one will show up here.</span>';
    return;
  }
  mix.innerHTML = '<span class="k-l">How customers paid</span><span class="mixbar">' +
    parts.map(function (p) { return '<span class="seg" style="width:0;background:' + p.color + '" data-w="' + (p.v / total * 100).toFixed(2) + '" title="' + p.label + '"></span>'; }).join("") +
    '</span><span class="mixleg">' +
    parts.map(function (p) { return '<span><i style="background:' + p.color + '"></i>' + p.label + " <b>" + money(p.v) + "</b></span>"; }).join("") + "</span>";
  requestAnimationFrame(function () {
    requestAnimationFrame(function () {
      Array.prototype.forEach.call(mix.querySelectorAll(".seg"), function (n) { n.style.width = n.dataset.w + "%"; });
    });
  });
}

// ---------------------------------------------------------------
// Loading data
// ---------------------------------------------------------------
async function loadProducts() {
  var data = await api("/products");
  allProducts = data.products;
  if (isReseller) {
    try {
      var shop = await api("/reseller/shop");
      var byId = {};
      shop.products.forEach(function (r) { byId[r.product_id] = r; });
      allProducts.forEach(function (p) {
        var r = byId[p.id];
        if (r) { p.price = r.price; p.company_price = r.company_price; }
      });
    } catch (e) { showMsg("msg", e.message, "error"); }
  }
  // remove sale lines for perfumes that no longer exist or have no stock
  Object.keys(sale).forEach(function (id) {
    var p = productById(Number(id));
    if (!p || sale[id] > p.stock) { delete sale[id]; delete custom[id]; }
  });
  drawChips();
  drawTiles();
  drawSale();
}

async function loadPromos() {
  try {
    var d = await api("/promos");
    livePromos = d.promos.filter(function (p) { return p.live; });
    chosen = chosen.filter(function (id) { return livePromos.some(function (p) { return p.id === id; }); });
  } catch (e) { livePromos = []; }
}

function promoNote(s) {
  var bits = (s.sale_promos || []).map(function (p) { return esc(p.promo_name) + " −" + money(p.discount); });
  var own = (s.sale_items || []).some(function (i) { return i.list_price !== null && Number(i.list_price) !== Number(i.price); });
  if (own) bits.push("own price");
  return bits.length ? "<small>" + bits.join(" · ") + "</small>" : "";
}

async function loadToday() {
  var day = today();
  var summary = await api("/pos/summary?date=" + day);
  var list = await api("/pos/sales?date=" + day);
  drawKpis(summary);

  var rows = document.getElementById("today-rows");
  document.getElementById("today-count").textContent = list.sales.length ? list.sales.length + (list.sales.length === 1 ? " sale" : " sales") : "";
  if (!list.sales.length) { rows.innerHTML = '<tr><td colspan="5" class="empty">No sales yet today.</td></tr>'; return; }
  rows.innerHTML = list.sales.map(function (s, i) {
    var items = s.sale_items.map(function (it) { return it.quantity + " × " + esc(it.product ? it.product.name : "Perfume"); }).join(", ");
    items += promoNote(s);
    var voided = s.status === "voided";
    return '<tr class="' + (voided ? "row-void" : "") + '" style="--i:' + Math.min(i, 12) + '"><td>' + timeText(s.created_at) + "</td><td>" +
      esc(s.employee ? s.employee.name : "") + "</td><td class=\"it\">" + items + '</td><td><span class="paytag ' + esc(s.payment_method) + '">' + esc(payBrand(s.payment_method).label) +
      "</span></td><td><b>" + money(s.total) + "</b>" + (voided ? ' <span class="badge out keep">VOIDED</span>' : "") + "</td></tr>";
  }).join("");
}

// ---------------------------------------------------------------
// Little effects: fly to cart, gold burst, clock
// ---------------------------------------------------------------
function reduced() { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; }

function flyToCart(fromEl) {
  if (reduced() || !fromEl || !fromEl.animate) return;
  var target = document.getElementById(window.innerWidth <= 980 ? "mb-count" : "cart-count");
  if (!target) return;
  var a = fromEl.getBoundingClientRect(), b = target.getBoundingClientRect();
  if (!b.width) return;
  var dot = document.createElement("span");
  dot.className = "fly";
  dot.style.left = (a.left + a.width / 2 - 20) + "px";
  dot.style.top = (a.top + a.height / 2 - 20) + "px";
  document.body.appendChild(dot);
  var dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
  var run = dot.animate([
    { transform: "translate(0,0) scale(1)", opacity: 1 },
    { transform: "translate(" + dx * 0.55 + "px," + (dy * 0.55 - 70) + "px) scale(.8)", opacity: 1, offset: 0.55 },
    { transform: "translate(" + dx + "px," + dy + "px) scale(.2)", opacity: .2 }
  ], { duration: 620, easing: "cubic-bezier(.4,.1,.2,1)" });
  run.onfinish = function () { dot.remove(); };
}

function goldBurst(x, y) {
  if (reduced()) return;
  var c = document.createElement("canvas");
  c.className = "burst";
  var w = c.width = window.innerWidth, h = c.height = window.innerHeight;
  document.body.appendChild(c);
  var g = c.getContext("2d");
  var cols = ["#ffe29a", "#e8b84b", "#d6246e", "#fff3ef"];
  var bits = [];
  for (var i = 0; i < 70; i++) {
    var ang = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 7;
    bits.push({ x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 4, r: 2 + Math.random() * 3.5, c: cols[i % cols.length], rot: Math.random() * 6, vr: (Math.random() - .5) * .4 });
  }
  var t0 = performance.now();
  (function frame(t) {
    var k = (t - t0) / 1500;
    g.clearRect(0, 0, w, h);
    bits.forEach(function (b) {
      b.vy += .22; b.vx *= .99; b.x += b.vx; b.y += b.vy; b.rot += b.vr;
      g.save(); g.globalAlpha = Math.max(0, 1 - k); g.translate(b.x, b.y); g.rotate(b.rot);
      g.fillStyle = b.c; g.fillRect(-b.r, -b.r * .55, b.r * 2, b.r * 1.1); g.restore();
    });
    if (k < 1) requestAnimationFrame(frame); else c.remove();
  })(t0);
}

function tickClock() {
  var now = new Date();
  var t = now.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" });
  var d = now.toLocaleDateString("en-PH", { weekday: "long", month: "long", day: "numeric", timeZone: "Asia/Manila" });
  document.getElementById("live-clock").textContent = t;
  document.getElementById("live-date").textContent = d;
}

// ---------------------------------------------------------------
// Pop-ups (review before saving, receipt after) and the phone order sheet
// ---------------------------------------------------------------
function openModal(id) {
  var m = document.getElementById(id);
  m.hidden = false;
  if (window.ScrollLock) window.ScrollLock.on();
  requestAnimationFrame(function () { requestAnimationFrame(function () { m.classList.add("open"); }); });
  var f = m.querySelector("[data-focus]");
  if (f) setTimeout(function () { f.focus(); }, 60);
}

function closeModal(id) {
  var m = document.getElementById(id);
  if (m.hidden) return;
  m.classList.remove("open");
  setTimeout(function () { m.hidden = true; }, 220);
  if (window.ScrollLock) window.ScrollLock.off();
}

function anyModalOpen() {
  return !document.getElementById("review").hidden || !document.getElementById("receipt").hidden;
}

var sheetOpen = false;
function setSheet(open) {
  if (open === sheetOpen) return;
  sheetOpen = open;
  document.body.classList.toggle("cart-open", open);
  if (window.ScrollLock) { if (open) window.ScrollLock.on(); else window.ScrollLock.off(); }
}

var pending = null;     // what the review pop-up is about to save

function payLabel(p) { return p === "cash" ? "Cash" : payBrand(p).label; }

function openReview() {
  if (!Object.keys(sale).length) return;
  if (!quote) { showMsg("cart-msg", "The price could not be checked. Please try again.", "error"); refreshQuote(); return; }
  var ref = "";
  if (EWALLETS.indexOf(payment) !== -1) {
    if (!payMethods.some(function (m) { return m.method === payment; })) {
      showMsg("cart-msg", payLabel(payment) + " is not set up yet. Choose another payment or ask the admin.", "error"); return;
    }
    ref = (document.getElementById("pay-ref").value || "").trim();
    if (ref.length < 4) {
      showMsg("cart-msg", "Type the reference number from the customer's " + payLabel(payment) + " receipt.", "error");
      document.getElementById("pay-ref").focus(); return;
    }
  }
  var total = Number(quote.total);
  var got = payment === "cash" ? cashReceived() : null;
  if (got !== null && got + 0.001 < total) {
    showMsg("cart-msg", "The cash received is less than the total. Add " + money(total - got) + " more, or clear the cash box.", "error");
    document.getElementById("cash-in").focus(); return;
  }
  hideMsg("cart-msg");
  pending = { ref: ref, got: got, total: total, quote: quote, payment: payment, note: document.getElementById("sale-note").value.trim() };

  var lines = quote.lines.map(function (l) {
    var p = productById(l.product_id);
    return '<div class="rv-line"><span class="cl-img">' + (p ? pv(p) : "") + '</span><span class="rv-n"><b>' + esc(l.name) + "</b><small>" + l.quantity + " × " + money(l.price) + (l.custom ? " · your price" : "") + "</small></span><span class=\"rv-a\">" + money(l.price * l.quantity) + "</span></div>";
  }).join("");
  var extra = quote.promos.map(function (a) { return '<div class="rv-row minus"><span>' + esc(a.name) + "</span><span>−" + money(a.discount) + "</span></div>"; }).join("");
  var pay = '<div class="rv-row"><span>Payment</span><span>' + esc(payLabel(payment)) + "</span></div>";
  if (ref) pay += '<div class="rv-row"><span>Reference</span><span>' + esc(ref) + "</span></div>";
  if (got !== null) pay += '<div class="rv-row"><span>Cash received</span><span>' + money(got) + '</span></div><div class="rv-row ok"><span>Change to give</span><span>' + money(got - total) + "</span></div>";
  document.getElementById("rv-body").innerHTML = '<div class="rv-lines">' + lines + "</div>" + extra + pay;
  document.getElementById("rv-total").textContent = money(total);
  var ok = document.getElementById("rv-ok");
  ok.disabled = false;
  ok.querySelector("span").textContent = "Record sale";
  openModal("review");
}

async function confirmSale(ev) {
  if (!pending) return;
  var btn = document.getElementById("rv-ok");
  btn.disabled = true;
  btn.querySelector("span").textContent = "Saving...";
  var snap = pending;
  try {
    var res = await api("/pos/sales", "POST", {
      items: saleItems(), payment_method: snap.payment, payment_reference: snap.ref || null,
      note: snap.note || null, promo_ids: chosen
    });
    closeModal("review");
    sale = {}; custom = {}; chosen = [];
    document.getElementById("sale-note").value = "";
    document.getElementById("cash-in").value = "";
    pending = null;
    setSheet(false);
    drawPayShow();
    showReceipt(res, snap);
    if (ev) goldBurst(ev.clientX || window.innerWidth / 2, ev.clientY || window.innerHeight / 2);
    if (navigator.vibrate) navigator.vibrate(18);
    await loadPromos();
    await loadProducts();
    await loadToday();
  } catch (err) {
    closeModal("review");
    showMsg("cart-msg", err.message, "error");
    await loadPromos();
    await loadProducts();
  }
}

function showReceipt(res, snap) {
  var q = snap.quote;
  var lines = q.lines.map(function (l) {
    return '<div class="rc-line"><span>' + l.quantity + " × " + esc(l.name) + "</span><span>" + money(l.price * l.quantity) + "</span></div>";
  }).join("");
  var promos = q.promos.map(function (a) { return '<div class="rc-line minus"><span>' + esc(a.name) + "</span><span>−" + money(a.discount) + "</span></div>"; }).join("");
  var tail = '<div class="rc-line"><span>Paid with</span><span>' + esc(payLabel(snap.payment)) + "</span></div>";
  if (snap.got !== null) tail += '<div class="rc-line"><span>Cash received</span><span>' + money(snap.got) + '</span></div><div class="rc-line big"><span>Change</span><span>' + money(snap.got - snap.total) + "</span></div>";
  document.getElementById("rc-body").innerHTML =
    '<div class="rc-check"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="23"/><path d="M15 27l8 8 15-17"/></svg></div>' +
    "<h3>Sale recorded</h3><p class=\"rc-sub\">Sale #" + esc(res.id) + " · " + new Date().toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" }) + "</p>" +
    '<div class="rc-lines">' + lines + promos + "</div>" +
    '<div class="rc-total"><span>Total</span><b>' + money(res.total) + "</b></div>" + tail;
  openModal("receipt");
}

// ---------------------------------------------------------------
// Start
// ---------------------------------------------------------------
document.addEventListener("DOMContentLoaded", async function () {
  var user = await requireRole(["employee", "admin"]);
  if (!user) return;
  me = user;
  isReseller = user.role === "employee";

  tickClock();
  setInterval(tickClock, 20000);

  document.getElementById("tiles").innerHTML = new Array(8 + 1).join('<div class="pcard sk"><span class="pc-media"></span><span class="pc-info"><i></i><i></i><i></i></span></div>');

  var search = document.getElementById("search");
  search.addEventListener("input", drawTiles);
  search.addEventListener("keydown", function (e) {
    if (e.key !== "Enter") return;
    var list = visibleProducts().filter(function (p) { return leftOf(p) > 0; });
    if (list.length === 1) { addToSale(list[0].id); search.select(); }
  });
  document.getElementById("sort").addEventListener("change", function (e) { sortBy = e.target.value; drawTiles(); });

  document.getElementById("chips").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-cat]");
    if (!b) return;
    category = b.dataset.cat;
    drawChips();
    drawTiles();
  });

  document.getElementById("tiles").addEventListener("click", function (e) {
    var b = e.target.closest("button.pcard");
    if (!b || b.disabled) return;
    if (addToSale(Number(b.dataset.id))) flyToCart(b.querySelector(".pc-media"));
  });

  document.getElementById("sale-lines").addEventListener("change", function (e) {
    var inp = e.target.closest("input[data-price]");
    if (!inp) return;
    var id = Number(inp.dataset.price), p = productById(id);
    var v = Number(inp.value);
    var lowest = isReseller && p.company_price ? Number(p.company_price) : 1;
    if (!(v >= lowest)) { toast("Lowest price is " + money(lowest) + (isReseller ? " (company price)" : "")); delete custom[id]; }
    else if (v === Number(p.price)) delete custom[id];
    else custom[id] = Math.round(v * 100) / 100;
    hideMsg("cart-msg");
    drawSale();
  });

  document.getElementById("promo-pick").addEventListener("change", function (e) {
    var c = e.target.closest("input[data-promo]");
    if (!c) return;
    var id = Number(c.dataset.promo);
    chosen = chosen.filter(function (x) { return x !== id; });
    if (c.checked) chosen.push(id);
    hideMsg("cart-msg");
    drawSale();
  });

  document.getElementById("sale-lines").addEventListener("click", function (e) {
    var r = e.target.closest("button[data-reset]");
    if (r) { delete custom[Number(r.dataset.reset)]; drawSale(); return; }
    var b = e.target.closest("button[data-act]");
    if (!b) return;
    var id = Number(b.dataset.id);
    var p = productById(id);
    var act = b.dataset.act;
    if (act === "plus") {
      if (sale[id] + 1 > p.stock) { toast("Only " + p.stock + " in stock"); return; }
      sale[id] += 1;
    } else if (act === "minus") {
      sale[id] -= 1;
      if (sale[id] <= 0) { delete sale[id]; delete custom[id]; }
    } else {
      delete sale[id]; delete custom[id];
    }
    drawSale();
  });

  document.getElementById("pay-options").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-pay]");
    if (!b) return;
    payment = b.dataset.pay;
    Array.prototype.forEach.call(document.querySelectorAll("#pay-options button"), function (x) { x.classList.toggle("active", x === b); });
    hideMsg("cart-msg");
    drawCash();
    drawPayShow();
  });

  document.getElementById("cash-in").addEventListener("input", drawCash);
  document.getElementById("cash-quick").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-cash]");
    if (!b) return;
    document.getElementById("cash-in").value = b.dataset.cash;
    drawCash();
  });

  document.getElementById("clear-btn").addEventListener("click", function () {
    if (!Object.keys(sale).length) return;
    sale = {}; custom = {}; chosen = []; hideMsg("cart-msg");
    document.getElementById("cash-in").value = "";
    drawSale();
  });

  document.getElementById("record-btn").addEventListener("click", openReview);
  document.getElementById("rv-ok").addEventListener("click", confirmSale);
  document.getElementById("rv-back").addEventListener("click", function () { closeModal("review"); });
  document.getElementById("rc-done").addEventListener("click", function () { closeModal("receipt"); });
  ["review", "receipt"].forEach(function (id) {
    document.getElementById(id).addEventListener("click", function (e) { if (e.target === this) closeModal(id); });
  });

  // phone: the order slides up from the bottom
  document.getElementById("m-open").addEventListener("click", function () { setSheet(true); });
  document.getElementById("cart-close").addEventListener("click", function () { setSheet(false); });
  document.getElementById("cart-scrim").addEventListener("click", function () { setSheet(false); });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      if (!document.getElementById("review").hidden) closeModal("review");
      else if (!document.getElementById("receipt").hidden) closeModal("receipt");
      else if (sheetOpen) setSheet(false);
      return;
    }
    var typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || "");
    if (e.key === "/" && !typing && !anyModalOpen()) { e.preventDefault(); search.focus(); search.select(); }
  });

  window.addEventListener("resize", function () { if (window.innerWidth > 980 && sheetOpen) setSheet(false); });

  try {
    payMethods = await loadPayMethods();
    await loadPromos();
    await loadProducts();
    await loadToday();
  } catch (err) {
    showMsg("msg", err.message, "error");
  }
});
