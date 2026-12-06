// The overview of /guides/: filter the cards (and dim the sidebar) as you type.
(function () {
  var input = document.querySelector('.g-search input');
  if (!input) return;
  var cards = [].slice.call(document.querySelectorAll('.g-card'));
  var heads = [].slice.call(document.querySelectorAll('.g-gh'));
  var none = document.querySelector('.g-none');
  var side = [].slice.call(document.querySelectorAll('.docs-nav a[data-q]'));
  input.addEventListener('input', function () {
    var q = input.value.trim().toLowerCase(), shown = 0;
    cards.forEach(function (c) { var on = !q || c.textContent.toLowerCase().indexOf(q) >= 0; c.hidden = !on; if (on) shown++; });
    heads.forEach(function (h) { var g = h.nextElementSibling; h.hidden = g && !g.querySelector('.g-card:not([hidden])'); g.hidden = h.hidden; });
    side.forEach(function (a) { a.classList.toggle('g-dim', !!q && a.getAttribute('data-q').indexOf(q) < 0); });
    none.hidden = shown > 0;
  });
})();
