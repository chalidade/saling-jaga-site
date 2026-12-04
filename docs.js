// The build guides (/devices/proton/, /devices/ion/ and their /id/ pages) as documentation: one section
// at a time, picked by the #hash, so a section or a step (#langkah-3) can be linked. Without this
// script every section shows, one after another.
(function () {
  var root = document.querySelector('.docs');
  if (!root) return;
  var secs = [].slice.call(root.querySelectorAll('.doc'));
  var nav = root.querySelector('.docs-nav');
  var links = [].slice.call(nav.querySelectorAll('a'));

  function show(hash, scroll) {
    var t = null;
    try { t = hash.length > 1 && document.getElementById(decodeURIComponent(hash.slice(1))); } catch (e) {}
    var sec = (t && t.closest && t.closest('.doc')) || secs[0];
    secs.forEach(function (s) { s.hidden = s !== sec; });
    links.forEach(function (a) {
      if (a.getAttribute('href') === '#' + sec.id) {
        a.setAttribute('aria-current', 'location');
        nav.scrollLeft = a.offsetLeft - 20; // the strip on phones keeps the current section in view
      } else a.removeAttribute('aria-current');
    });
    window.dispatchEvent(new Event('resize')); // the 3D view sizes itself to a section that was hidden
    if (scroll) (t && t !== sec ? t : root).scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  root.classList.add('on');
  show(location.hash, false);
  // The browser jumps to a #hash before this script runs, while its section is still hidden.
  if (location.hash.length > 1) window.addEventListener('load', function () { show(location.hash, true); });
  window.addEventListener('hashchange', function () { show(location.hash, true); });
})();
