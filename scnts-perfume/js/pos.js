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
  hideMsg("msg");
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
  if (!n) document.body.classList.remove("cart-open");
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
    showMsg("msg", err.message, "error");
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
  var card = function (cls, ico, 
