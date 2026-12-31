// Written for browsers from long ago, so that they can say what is wrong instead of staying blank.
(function () {
  var w = window, ok = false;
  try { ok = 'noModule' in document.createElement('script') && typeof w.OffscreenCanvas === 'function' && typeof w.structuredClone === 'function' && typeof w.WebAssembly === 'object' && !!Array.prototype.findLast && !!w.ReadableStream; } catch (e) { ok = false; }
  try { if (ok) { var url = URL.createObjectURL(new Blob([''], { type: 'text/javascript' })), asks = false; new Worker(url, { get type() { asks = true; return 'module'; } }).terminate(); URL.revokeObjectURL(url); ok = asks; } } catch (e) { ok = false; }
  if (ok) return;
  var say = function () { var p = document.createElement('p'); p.setAttribute('role', 'alert'); p.style.cssText = 'position:fixed;left:32px;right:32px;top:45%;margin:0;text-align:center;font:17px/1.45 -apple-system,system-ui,"Segoe UI",sans-serif;z-index:99'; p.appendChild(document.createTextNode('This browser is too old for Muestro. A newer one will open your file.')); document.body.innerHTML = ''; document.body.appendChild(p); };
  if (document.body) say(); else document.addEventListener('DOMContentLoaded', say);
})();
