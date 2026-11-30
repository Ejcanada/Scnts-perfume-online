// shop.js - used by shop.html, index.html (featured) and favorites.html

var productsById = {};
var favIds = new Set();

async function loadFavIds() {
  if (!getToken()) { favIds = new Set(); return; }   // guests have no favorites
  try {
    var data = await api("/favorites");
    favIds = new Set(data.favorites.map(function (f) { return f.product_id; }));
  } catch (e) {
    favIds = new Set();
  }
}

function drawProducts(list, gridId, emptyText) {
  var grid = document.getElementById(gridId);
  if (!list.length) {
    grid.innerHTML = '<p class="empty">' + esc(emptyText || "No perfumes found.") + "</p>";
    return;
  }
  list.forEach(function (p) { productsById[p.id] = p; });
  grid.innerHTML = list.map(function (p) { return productCard(p, favIds.has(p.id)); }).join("");
}

// Clicks on the heart and the Add to cart buttons
function setupGridClicks(gridId, afterFavChange) {
  document.getElementById(gridId).addEventListener("click", async function (e) {
    var btn = e.target.closest("button[data-act]");
    if (!btn) return;
    var id = Number(btn.dataset.id);
    var product = productsById[id];

    if (btn.dataset.act === "cart") {
      addToCart(product, 1);
    }

    if (btn.dataset.act === "fav") {
      if (!requireLogin()) return;
      try {
        if (favIds.has(id)) {
          await api("/favorites/" + id, "DELETE");
          favIds.delete(id);
        } else {
          await api("/favorites/" + id, "POST");
          favIds.add(id);
        }
        btn.classList.toggle("on", favIds.has(id));
        btn.textContent = favIds.has(id) ? "♥" : "♡";
        if (afterFavChange) afterFavChange(id);
      } catch (err) {
        toast(err.message);
      }
    }
  });
}

// ---------- shop page ----------
// Ticker speed in pixels per second. Lower number = slower.
var TICKER_SPEED = 45;

async function loadShop() {
  var q = document.getElementById("search").value.trim();
  var cat = document.getElementById("category").value;
  var sort = (document.getElementById("sort") || {}).value || "";
  var params = [];
  if (q) params.push("q=" + encodeURIComponent(q));
  if (cat) params.push("category=" + encodeURIComponent(cat));
  var grid = document.getElementById("grid");
  if (!grid.children.length || grid.querySelector(".empty")) grid.innerHTML = new Array(8).join('<div class="card skel"><div class="pimg"></div><div class="card-body"><i></i><i></i></div></div>');
  try {
    var data = await api(shopPath("/products" + (params.length ? "?" + params.join("&") : "")));
    var list = data.products.slice();
    if (sort === "low") list.sort(function (a, b) { return a.price - b.price; });
    else if (sort === "high") list.sort(function (a, b) { return b.price - a.price; });
    else if (sort === "az") list.sort(function (a, b) { return String(a.name).localeCompare(b.name); });
    drawProducts(list, "grid", "No perfumes found. Try another name or category.");
    Array.prototype.forEach.call(grid.querySelectorAll(".card"), function (c, i) { c.style.setProperty("--i", i); });
    var n = document.getElementById("count"); if (n) n.textContent = list.length + (list.length === 1 ? " fragrance" : " fragrances");
    var h = document.getElementById("hero-count"); if (h && !q && !cat) h.textContent = list.length;
    var t = document.getElementById("ticker-track");
    if (t && !q && !cat && list.length) { var row = list.map(function (p) { return "<span>" + esc(p.name) + "</span><em>\u2726</em>"; }).join(""); t.innerHTML = row + row; t.style.animationDuration = Math.max(20, Math.round((t.scrollWidth / 2) / TICKER_SPEED)) + "s"; }
  } catch (err) {
    grid.innerHTML = '<p class="empty">' + esc(err.message) + "</p>";
  }
}

function startShop() {
  var timer;
  document.getElementById("search").addEventListener("input", function () {
    clearTimeout(timer);
    timer = setTimeout(loadShop, 300);
  });
  document.getElementById("category").addEventListener("change", loadShop);
  var so = document.getElementById("sort"); if (so) so.addEventListener("change", loadShop);
  // category chips drive the (hidden) select so the old logic keeps working
  var chips = document.querySelectorAll(".chip[data-cat]");
  function syncChips() { var v = document.getElementById("category").value; chips.forEach(function (c) { c.classList.toggle("on", c.dataset.cat === v); c.setAttribute("aria-pressed", c.dataset.cat === v); }); }
  chips.forEach(function (c) { c.addEventListener("click", function () { document.getElementById("category").value = c.dataset.cat; syncChips(); loadShop(); }); });
  syncChips();
  setupGridClicks("grid");
  loadFavIds().then(loadShop);
}


// ---- smart filter bar: hides while you scroll down so it never covers the perfumes, comes back when you scroll up ----
(function smartShopBar() {
  var bar = document.getElementById("shop-bar");
  if (!bar) return;
  var root = document.documentElement, last = Math.max(0, window.pageYOffset || 0), acc = 0, away = false, ticking = false, backTimer = 0;

  function setAway(v) {
    if (v === away) return;
    away = v;
    root.classList.toggle("bar-away", v);
    if ("inert" in bar) bar.inert = v;
    bar.setAttribute("aria-hidden", v ? "true" : "false");
    if (!v) {
      root.classList.add("bar-back");
      clearTimeout(backTimer);
      backTimer = setTimeout(function () { root.classList.remove("bar-back"); }, 900);
    }
  }

  function tick() {
    ticking = false;
    var y = Math.max(0, window.pageYOffset || 0);
    var d = y - last;
    last = y;
    if (document.body.classList.contains("scroll-locked")) return;
    var top = bar.parentElement ? bar.parentElement.getBoundingClientRect().top + y : 0;
    var range = Math.max(1, document.documentElement.scrollHeight - innerHeight - top);
    bar.style.setProperty("--p", Math.min(1, Math.max(0, (y - top) / range)).toFixed(3));
    bar.classList.toggle("stuck", y > top + 40);
    if (bar.contains(document.activeElement)) { setAway(false); acc = 0; return; }   // typing in search: keep it
    if (y < 200) { setAway(false); acc = 0; return; }                               // near the top: always show
    if ((d > 0) !== (acc > 0)) acc = 0;                                            // direction changed
    acc += d;
    if (acc > 14) setAway(true);
    else if (acc < -10) setAway(false);
  }

  window.addEventListener("scroll", function () {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(tick);
  }, { passive: true });
  window.addEventListener("resize", tick);
  tick();
})();
