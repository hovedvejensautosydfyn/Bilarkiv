/* Laver én PDF af et eller flere JPG-billeder (én A4-side pr. billede) – helt i telefonen, uden noget fra nettet.
 * Billedet lægges ind uændret (DCTDecode), så bonen er lige så skarp som billedet. Siden vendes efter billedet (stående/liggende),
 * og billedet fylder siden med 18 pt margen og bevarer sine forhold.
 * BILAG_PDF.build([{ bytes: Uint8Array (JPG), w, h }]) -> Uint8Array (PDF) */
(function (root) {
  'use strict';
  var A4W = 595.28, A4H = 841.89, MARGIN = 18;
  function num(n) { return (Math.round(n * 100) / 100).toFixed(2).replace(/\.?0+$/, '') || '0'; }
  function ascii(s) { var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; }

  function build(pages) {
    if (!pages || !pages.length) throw new Error('Ingen billeder.');
    var parts = [], offsets = [], size = 0;
    function push(b) { if (typeof b === 'string') b = ascii(b); parts.push(b); size += b.length; }
    function obj(n, body) { offsets[n] = size; push(n + ' 0 obj\n'); body(); push('\nendobj\n'); }
    push('%PDF-1.4\n%âãÏÓ\n');
    var n = pages.length, kids = [];
    // 1 = katalog, 2 = sider, derefter 3 objekter pr. side: side, billede, indhold
    for (var i = 0; i < n; i++) kids.push((3 + i * 3) + ' 0 R');
    obj(1, function () { push('<< /Type /Catalog /Pages 2 0 R >>'); });
    obj(2, function () { push('<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>'); });
    pages.forEach(function (p, i) {
      if (!(p.bytes instanceof Uint8Array) || p.bytes[0] !== 0xFF || p.bytes[1] !== 0xD8) throw new Error('Billede ' + (i + 1) + ' er ikke en JPG.');
      if (!(p.w > 0 && p.h > 0)) throw new Error('Billede ' + (i + 1) + ' mangler mål.');
      var land = p.w > p.h, pw = land ? A4H : A4W, ph = land ? A4W : A4H;
      var s = Math.min((pw - 2 * MARGIN) / p.w, (ph - 2 * MARGIN) / p.h), dw = p.w * s, dh = p.h * s, dx = (pw - dw) / 2, dy = (ph - dh) / 2;
      var pg = 3 + i * 3, im = pg + 1, ct = pg + 2;
      var content = 'q ' + num(dw) + ' 0 0 ' + num(dh) + ' ' + num(dx) + ' ' + num(dy) + ' cm /Im0 Do Q';
      obj(pg, function () { push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + num(pw) + ' ' + num(ph) + '] /Resources << /XObject << /Im0 ' + im + ' 0 R >> >> /Contents ' + ct + ' 0 R >>'); });
      obj(im, function () {
        push('<< /Type /XObject /Subtype /Image /Width ' + Math.round(p.w) + ' /Height ' + Math.round(p.h) + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.bytes.length + ' >>\nstream\n');
        push(p.bytes); push('\nendstream');
      });
      obj(ct, function () { push('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream'); });
    });
    var total = 3 + n * 3, xref = size;
    var x = 'xref\n0 ' + total + '\n0000000000 65535 f \n';
    for (var k = 1; k < total; k++) x += ('0000000000' + offsets[k]).slice(-10) + ' 00000 n \n';
    push(x + 'trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    var out = new Uint8Array(size), at = 0;
    parts.forEach(function (b) { out.set(b, at); at += b.length; });
    return out;
  }
  root.BILAG_PDF = { build: build };
})(typeof window !== 'undefined' ? window : this);
