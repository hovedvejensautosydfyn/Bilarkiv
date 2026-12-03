/* Annoncetekst, version 2 (trin 1, 2/12-2026): korrekt, konkret og troværdig tekst. Ingen AI, intet net.
 * Kode skriver alt: titel, tillidslinje, kort fortalt (ud fra felterne), fakta, udstyr, kendte fejl og bund.
 * Bagefter tjekker koden teksten (tal mod felterne, forbudte ord, markdown, emojis, VERSALER, engros/forbruger).
 * Reglerne står i "research_notes/Bilannoncer der sælger hurtigt.md" (Olivers 14 regler).
 *
 * BA.ad.prefill(car, items, raw, now) -> felterne (fra bilen i Bilarkiv + det, der kan læses i AutoDesktop-teksten)
 * BA.ad.build(f, mode, now)            -> annonceteksten. mode 'bilinfo' (ren tekst til Bilbasen/DBA/Biltorvet) eller 'social' (Facebook/TikTok)
 * BA.ad.check(text, f, mode, now)      -> [{ lvl: 'fejl'|'advarsel', msg }]  (fejl = må ikke kopieres uden advarsel)
 * BA.ad.ask(f, now)                    -> "Spørg Oliver": [{ k: felt, msg }] – oplysninger, der mangler eller er uenige
 * BA.ad.analyse(raw)                   -> det, der kan læses i teksten fra AutoDesktop
 * Ren logik: ingen skærm. ES5 og ingen regex-"lookbehind" (ældre iPhones).
 */
(function () {
  'use strict';
  var BA = window.BA = window.BA || {};

  var V = 2;   // kladdens version: kladder fra den gamle annonce (med emojis) bruges ikke
  var TILLID = 'Prisen er inkl. nummerplader, omregistrering og klargøring. Bilen sælges med 2 års reklamationsret efter købeloven.';
  var ENGROS = 'Sælges kun til CVR-registreret virksomhed, uden reklamationsret.';
  var FORMIDLING = 'Formidlingssalg: Bilen sælges for en privat ejer. Hovedvejens Auto Sydfyn formidler salget.';
  var ADR = 'Hovedvejens Auto Sydfyn, Hovedvejen 41, 5771 Stenstrup';
  var TLF = 'Tlf. 60 99 25 85 (man-fre 8-18, lør-søn 12-16) - h-auto.dk';
  var BUND = ['Byttebil er velkommen. Prøvetur og fremvisning efter aftale.', ADR, TLF];
  var BUND_ENGROS = ['Fremvisning efter aftale.', ADR, TLF];
  var MAX_UDSTYR = 10, MAX_KORT = 5;

  // ---------- udstyr ----------
  // Ord, som køberne søger på (Bilinfo/DMR skriver det ofte anderledes)
  var OMDOEB = [
    [/^(aircondition|klimaanlæg|aircon|airconditionanlæg)$/i, 'Aircondition'],
    [/^(fuldaut\.? klima|automatisk klima(anlæg)?|klimaautomatik)$/i, 'Automatisk klimaanlæg'],
    [/^(2 zone klima|2-zoners? klima(anlæg)?)$/i, '2-zoners klimaanlæg'],
    [/^(fartpilot|fast hastighed)$/i, 'Fartpilot'],
    [/^parkeringssensor \(bag\)$/i, 'Parkeringssensor bag'], [/^parkeringssensor \(for\)$/i, 'Parkeringssensor for'],
    [/^(træk|anhængertræk|fastmonteret træk|anhængertræk fast)$/i, 'Anhængertræk'],
    [/^musikstreaming via bluetooth$/i, 'Bluetooth-musikstreaming'],
    [/^(håndfrit til mobil|håndfri telefon|håndfri)$/i, 'Håndfri telefon (Bluetooth)'],
    [/^(fjernb\.? centrallås|fjernbetjent centrallås)$/i, 'Fjernbetjent centrallås'],
    [/^(4x el-ruder|elruder for\/bag|el-ruder for og bag)$/i, 'Elruder for og bag'],
    [/^el-sidespejle m(\.|\/| med) ?varme$/i, 'El-spejle med varme'],
    [/^(højdejust\.? førersæde|højdejusterbart førersæde)$/i, 'Højdejusterbart førersæde'],
    [/^(multifunktionsrat og læderrat|læderrat og multifunktionsrat)$/i, 'Multifunktionsrat i læder'],
    [/^(led kørelys)$/i, 'LED-kørelys'], [/^(fuld led forlygter)$/i, 'LED-forlygter'],
    [/^(isofix)$/i, 'Isofix'], [/^(auto\.? nødbremse|automatisk nødbremsesystem)$/i, 'Automatisk nødbremse']
  ];
  // Ikke udstyr (regel 13): må aldrig stå i udstyrslisten
  var IKKE_UDSTYR = /tophastighed|brændstof|co2|co₂|ejerafgift|afgift|forbrug|km\/l|g\/km|årgang|kilometer|\bkm\b|antal (døre|gear|sæder)|\bhk\b/i;
  // Udstyr, som ikke er et salgsargument (standard eller står i Bilbasens felter): sorteres fra, men er ikke en fejl
  var KEDELIG = /^servo|sædebetræk|stofindtræk|^abs|antispin|^esp\b|esp \/ esc|airbag|selealarm|12 ?v|^aux|sd kort|kopholder|dk pakke|^centrallås$|^usb|start\/stop|tonede ruder$|bagagerumsdækken|dæktryk|kørecomputer|justerbart rat|splitbagsæde|^radio$|^cd|^bluetooth$|nedbl\. bakspejl|bakspejl m\. nedbl|automatgear|elektrisk parkeringsbremse/i;
  // Dyrt udstyr, som Bilinfo/DMR ofte har forkert (fx navigation på en Citigo Ambition): skal bekræftes af Oliver
  var BEKRAEFT = /navigation|carplay|android auto|bakkamera|læder(?!rat)|panorama|soltag|xenon|matrix|adaptiv|head-?up|360|massage/i;
  var BEKRAEFT_TEKST = [['Navigation', /navigation/i], ['Apple CarPlay', /carplay/i], ['Android Auto', /android auto/i], ['Bakkamera', /bakkamera/i], ['Panoramatag', /panorama/i],
    ['Soltag', /soltag/i], ['Læderindtræk', /læderindtræk|lædersæder/i], ['Xenon', /xenon/i], ['Adaptiv fartpilot', /adaptiv fartpilot/i], ['Head-up display', /head-?up/i]];
  // Grupper, så "Træk" og "Anhængertræk" eller "Fuldaut. klima" og "Klimaanlæg" regnes for det samme
  var GRUPPER = [['klima', /klima|aircon/i], ['traek', /^(fastmonteret |aftageligt )?træk\b|anhængertræk/i], ['fartpilot', /fartpilot|fast hastighed/i], ['bt', /bluetooth|håndfri/i], ['ruder', /el-?ruder/i],
    ['spejl', /spejl/i], ['laas', /centrallås/i], ['psensor', /parkeringssensor|p-sensor/i], ['alu', /alufælge/i], ['nav', /navigation/i], ['nodbremse', /nødbrems/i]];
  var PRIORITET = [/anhængertræk/i, /klima|aircon/i, /sædevarme/i, /fartpilot|adaptiv/i, /carplay|android|navigation/i, /bakkamera|parkeringssensor/i,
    /nøglefri/i, /alufælge/i, /led|xenon|lygte|lys/i, /bluetooth|håndfri/i, /isofix/i, /elruder|el-spejle|spejle/i, /rat/i, /centrallås/i, /nødbrems|vognbane|blindvinkel/i];

  function rens(t) {
    return String(t || '').replace(/\*\*/g, '').replace(/ /g, ' ').replace(/\r/g, '')
      .replace(/^[ \t]*#+[ \t]*/gm, '')
      .replace(/^\s*Beskrivelse\s*\n/i, '');
  }
  function digits(s) { return String(s == null ? '' : s).replace(/\D/g, ''); }
  function lines(s) { return String(s == null ? '' : s).split('\n').map(function (x) { return x.trim(); }).filter(Boolean); }
  function fmtKm(n) { var d = digits(n); return d ? d.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : ''; }
  function stripBullet(l) { return String(l).replace(/^[\s\-•*–▪️✅❗⚠️👉📋🔧📍📞🌐ℹ️]+/g, '').replace(/[\s.]+$/, '').trim(); }
  function norm(l) { return stripBullet(l).toLowerCase().replace(/\s+/g, ' '); }
  function mmyyyy(s) {
    var m = String(s || '').match(/^(\d{4})-(\d{2})-\d{2}/); if (m) return m[2] + '/' + m[1];
    m = String(s || '').match(/(\d{1,2})\s*[\/.-]\s*(\d{4})/); if (m) return ('0' + m[1]).slice(-2) + '/' + m[2];
    return '';
  }
  function year(s) { var m = String(s || '').match(/(\d{4})/); return m ? m[1] : ''; }
  function maanederTil(mmyy, now) {
    var m = String(mmyy || '').match(/(\d{1,2})\/(\d{4})/); if (!m) return null;
    var nu = now || new Date();
    return (Number(m[2]) - nu.getFullYear()) * 12 + (Number(m[1]) - 1 - nu.getMonth());
  }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }

  function omdoeb(x) {
    x = String(x || '').trim().replace(/\s+/g, ' ');
    for (var i = 0; i < OMDOEB.length; i++) if (OMDOEB[i][0].test(x)) return OMDOEB[i][1];
    return cap(x);
  }
  function erUdstyr(x) { return !!x && !IKKE_UDSTYR.test(x) && x.length <= 60; }
  /** Rydder udstyrslisten: købernes ord, ingen dubletter, intet ikke-udstyr, det mest salgbare først. */
  function sortEquip(liste) {
    var l = [], set = {};
    (liste || []).forEach(function (x) { x = omdoeb(x); var k = x.toLowerCase(); if (x && erUdstyr(x) && !KEDELIG.test(x) && !set[k]) { set[k] = 1; l.push(x); } });
    // Samme ting to gange ("Alufælge" og "16 tommer Alufælge", "Aircondition" og "Automatisk klimaanlæg"): kun den mest beskrivende
    var bedst = {};
    l.forEach(function (x) { var g = gruppe(x); if (g && SAMMEN[g] && (!bedst[g] || x.length > bedst[g].length)) bedst[g] = x; });
    l = l.filter(function (x) { var g = gruppe(x); return !(g && SAMMEN[g]) || bedst[g] === x; });
    var pf = l.filter(function (x) { return /^parkeringssensor (for|bag)$/i.test(x); });
    if (pf.length === 2) { l = l.filter(function (x) { return pf.indexOf(x) < 0; }); l.push('Parkeringssensorer for og bag'); }
    return sortListe(l);
  }
  var SAMMEN = { klima: 1, traek: 1, alu: 1, ruder: 1, spejl: 1, laas: 1, nodbremse: 1 };
  function gruppe(x) { for (var i = 0; i < GRUPPER.length; i++) if (GRUPPER[i][1].test(x)) return GRUPPER[i][0]; return ''; }
  function score(x) { for (var i = 0; i < PRIORITET.length; i++) if (PRIORITET[i].test(x)) return i; return 99; }
  function sortListe(l) {
    return l.map(function (x, i) { return { x: x, i: i, s: score(x) }; }).sort(function (a, b) { return a.s - b.s || a.i - b.i; }).map(function (o) { return o.x; });
  }
  function noegle(x) {
    var o = omdoeb(x);
    for (var i = 0; i < GRUPPER.length; i++) if (GRUPPER[i][1].test(o)) return GRUPPER[i][0];
    return (o.toLowerCase().match(/[a-zæøå0-9]{3,}/) || [''])[0];
  }
  /** Står udstyret i en af listerne? (fx "Anhængertræk" i "Træk") */
  function iListe(x, liste) {
    var n = noegle(x);
    return !!n && (liste || []).some(function (y) { return noegle(y) === n; });
  }
  function maaBekraeftes(x, f) { return BEKRAEFT.test(x) && !iListe(x, lines(f.bekraeftet)) && !iListe(x, f.udstyrEgen || []); }

  // ---------- AutoDesktop-teksten ----------
  var TRIMS = ['exclusive', 'comfort', 'comfortline', 'highline', 'trendline', 'style', 'titanium', 'trend', 'active', 'elegance', 'sport', 'sportline', 'glx', 'gls', 'limited', 'premium', 'prestige', 'allure',
    'intens', 'zen', 'life', 'ambition', 'plus', 'luxury', 'executive', 'momentum', 'inscription', 'edition', 'design', 'tekna', 'acenta', 'visia', 'n-connecta', 'gt', 'gt-line', 's-line', 'advance', 'essentia',
    'shine', 'feel', 'access', 'ambiente', 'r-line', 'emotion', 'xcellence', 'fr', 'se', 'sel', 'connect', 'business', 'platinum', 'attraction', 'selection', 'dynamic', 'urban', 'cool', 'lounge', 'pop', 'easy', 'club'];
  var MOTORORD = /^(tsi|tdi|tfsi|dci|crdi|hdi|tce|puretech|ecoboost|vti|dualjet|boosterjet|mpi|gdi|cdti|cdi|bluehdi|skyactiv|hybrid|e-tech|vvt-i|greentec|bmt|eco|start\/stop)$/i;
  function analyse(raw) {
    var t = rens(raw);
    var linjer = t.split('\n').map(function (l) { return l.trim(); });
    var r = { udstyr: [], fejl: [], fuld: [] };
    var titelIdx = -1;
    for (var q = 0; q < linjer.length; q++) if (linjer[q]) { titelIdx = q; break; }
    var titel = titelIdx >= 0 ? linjer[titelIdx] : '';
    var dele = titel.split(/\s+[–—-]\s+/);
    var navnDel = dele.shift() || '';
    dele.forEach(function (d) { if (/km\s*$/i.test(d)) r.km = fmtKm(d); });
    navnDel = navnDel.replace(/(\d+)\s+(hk|hp)\b/i, '$1HK');
    var ord = navnDel.split(/\s+/).filter(Boolean);
    var motorIdx = -1, hkIdx = -1, i;
    for (i = 0; i < ord.length; i++) { if (motorIdx < 0 && /^\d[,.]\d$/.test(ord[i])) motorIdx = i; if (hkIdx < 0 && /^\d+hk$/i.test(ord[i])) hkIdx = i; }
    if (hkIdx >= 0) r.hk = ord[hkIdx].replace(/hk/i, '');
    var doerOrd = ord.filter(function (w) { return /^\d[dD]$/.test(w); })[0];
    if (doerOrd) r.doereTitel = doerOrd[0];
    if (/\baut\.?$|\baut\.? /i.test(navnDel)) r.gear = 'Automatisk';
    if (motorIdx > 0) {
      r.navn = ord.slice(0, motorIdx).join(' ');
      var efter = ord.slice(motorIdx + 1).filter(function (w) { return !/^\d[dD]$/.test(w) && !/^\d+hk$/i.test(w) && !/^aut\.?$/i.test(w) && !/^\d+V$/i.test(w); });
      var vIdx = -1;
      efter.forEach(function (w, j) { if (TRIMS.indexOf(w.toLowerCase()) >= 0) vIdx = j; });
      if (vIdx >= 0) {
        r.variant = efter[vIdx];
        r.motor = [ord[motorIdx]].concat(efter.slice(0, vIdx)).join(' ');
      } else r.motor = [ord[motorIdx]].concat(efter.filter(function (w) { return MOTORORD.test(w); })).join(' ');
    } else if (ord.length) r.navn = ord.slice(0, 2).join(' ');

    var m, lille = t.toLowerCase();
    if (!r.km && (m = t.match(/(\d{1,3}(?:\.\d{3})+|\d{4,6})\s*km(?![\/\w])/i))) r.km = fmtKm(m[1]);
    if ((m = t.match(/\b(\d)-dørs\b/i)) || (m = t.match(/\b(\d|tre|fire|fem)\s+døre\b/i))) r.doereTekst = ({ tre: '3', fire: '4', fem: '5' })[m[1].toLowerCase()] || m[1];
    r.doere = r.doereTitel || r.doereTekst || '';
    r.braendstof = /plug-in/.test(lille) ? 'plug-in hybrid' : /\bhybrid/.test(lille) ? 'hybrid' : /\bdiesel/.test(lille) ? 'diesel' : /\bbenzin/.test(lille) ? 'benzin' : /\belbil\b/.test(lille) ? 'el' : '';
    if (!r.gear) {
      if (/manuel(?:t|le)?\s+gear|manuel gearkasse|gear(kasse)?:\s*manuel/.test(lille)) r.gear = 'Manuel';
      else if (/automatgear|automatisk gear|automatgearkasse|gear(kasse)?:\s*automatisk|\bdsg\b|\bcvt\b|steptronic|tiptronic|\bedc\b|powershift/.test(lille)) r.gear = 'Automatisk';
    }
    if ((m = t.match(/synet\s+(?:til\s+)?(\d{1,2}\s*[\/.-]\s*\d{4})/i))) r.synet = mmyyyy(m[1]);
    if (/\bkæde\b|kamkæde|time?ringskæde/i.test(t) && !/tandrem/i.test(t)) r.rem = 'kaede';
    else if (/tandrem\s+(?:er\s+)?(?:ny\s*)?skiftet|ny tandrem|nyskiftet tandrem/i.test(t)) r.rem = 'remskiftet';
    r.engros = /engros|\bcvr\b|kun til erhverv|kun til forhandler/i.test(t);
    r.noegler = antalNoegler(t);

    // Den fulde udstyrsliste: én lang linje med kommaer
    var fuldIdx = -1;
    linjer.forEach(function (l, li) { if (fuldIdx < 0 && li !== titelIdx && (l.match(/,/g) || []).length >= 8 && !/[.!?]$/.test(l)) fuldIdx = li; });
    if (fuldIdx >= 0) r.fuld = linjer[fuldIdx].split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    // Udstyr: linjer med "-"/"•" foran, ellers linjerne under en overskrift med "udstyr"
    var brugt = {};
    linjer.forEach(function (l, li) { var u = l.match(/^[-•*–✅]\s*(.+)$/); if (u) { r.udstyr.push(u[1].trim()); brugt[li] = true; } });
    if (!r.udstyr.length) {
      var h = -1;
      linjer.forEach(function (l, li) { if (h < 0 && /udstyr\s*:?$/i.test(l) && l.length < 50) h = li; });
      if (h >= 0) {
        var k = h + 1;
        while (k < linjer.length && !linjer[k]) k++;
        for (; k < linjer.length && linjer[k]; k++) {
          if (linjer[k].length > 70 || /[.!?]$/.test(linjer[k])) break;
          r.udstyr.push(linjer[k].replace(/[,;]$/, '')); brugt[k] = true;
        }
      }
    }
    if (!r.udstyr.length) r.udstyr = r.fuld.slice();
    // Fejl og mangler: sætninger om noget, der ikke virker eller er slidt
    var FEJL = /virker ikke|ikke (?:ud til at )?(?:at )?virke|defekt|\bfejl(?!fri)|\bslid|slidt|ridse|\bbule|\brust|\bmangler|skal skiftes|bør skiftes|trænger til|\blyser|sensitiv|\bstøj|\blarm|utæt|\brevne|stenslag|\bskade|\bknæk|brækket|\bløs\b|sives|kan ikke|lækker|hakker|\blugt|\bplet|flænge|misfarv|kradse|skramme|kun 1 nøgle/i;
    var GENERISK = /hvis du|giver mulighed|praktisk|kontakt|oplyst til|er blandt|velegnet|fremvisning|uden (?:fejl|mangler|skader)|fejlfri|engros|cvr|garanti/i;
    linjer.forEach(function (l, li) {
      if (li === titelIdx || li === fuldIdx || !l) return;
      l.replace(/([.!?;])\s+/g, '$1\u0001').split('\u0001').forEach(function (s) {
        s = stripBullet(s.replace(/^[^\wÆØÅæøå]+/, ''));
        // overskrifter ("Fejl og mangler:") og spørgsmål ("Mangler du en bil …?") er ikke fejl ved bilen
        if (!s || /[:?]$/.test(s) || /^(kendte )?fejl( og mangler)?$/i.test(s)) return;
        if (FEJL.test(s) && !GENERISK.test(s) && s.length < 200) r.fejl.push(cap(s.replace(/[.;]$/, '')));
      });
    });
    return r;
  }

  // ---------- felterne ----------
  /** Felterne til formularen. car + items (bilens poster) fylder ud; raw er AutoDesktops tekst (må være tom). */
  /** Nøgler og dæk fra gennemgangen ved ankomst (g03 "Servicebog og ekstra nøgle følger med", g11 "Mønsterdybde"), ellers fra AutoDesktop-teksten. */
  var TAL_ORD = { 'én': '1', en: '1', 'et': '1', to: '2', tre: '3', fire: '4' };
  function antalNoegler(s) {
    var m = String(s || '').match(/(\d+|én|en|et|to|tre|fire)\s*(?:stk\.?\s*)?(?:nøgler|nøgle|bilnøgler)/i);
    return m ? (TAL_ORD[m[1].toLowerCase()] || m[1]) : '';
  }
  /** Data fra nummerpladeopslaget, gemt på bilen (extra.dmr). */
  function dmrAf(car) { var x = car && car.extra && car.extra.dmr; return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; }
  /** kW -> hk (1 hk = 0,7355 kW). */
  function hkFraKw(kw) { var n = Number(kw); return n > 5 && n < 1500 ? String(Math.round(n / 0.73549875)) : ''; }
  /** ccm -> liter med komma (998 -> "1,0", 1498 -> "1,5"). */
  function literFraCcm(ccm) { var n = Number(ccm); return n > 300 && n < 10000 ? (Math.round(n / 100) / 10).toFixed(1).replace('.', ',') : ''; }
  function fraGennemgang(f, items, r) {
    var tj = {};
    items.forEach(function (i) { if (i.type === 'tjek' && i.list === 'gennemgang' && !i.deleted) tj[i.key] = i; });
    var g03 = tj.g03, g11 = tj.g11;
    f.noegler = antalNoegler(g03 && g03.note) || (g03 && g03.state === 'ok' ? '2' : '') || r.noegler || '';
    f.servicebog = !!(g03 && g03.state === 'ok');
    var n = g11 && g11.note ? rens(g11.note).slice(0, 60) : '';
    if (n && /^[\d\s,.\-–\/mm]+$/i.test(n)) n = 'mønsterdybde ' + n;
    f.daek = n;
  }
  function prefill(car, items, raw, now) {
    car = car || {}; items = items || [];
    var r = analyse(raw || '');
    var udstyrPoster = items.filter(function (i) { return i.type === 'udstyr' && !i.deleted; });
    var udstyrBil = udstyrPoster.map(function (i) { return i.name; });
    var fejlBil = items.filter(function (i) { return i.type === 'fejl' && !i.fixed && !i.deleted; }).map(function (i) { return i.text; });
    var konflikter = [];
    function vaelg(navn, fraBil, fraTekst, lig) {
      if (fraBil && fraTekst && !(lig ? lig(fraBil, fraTekst) : String(fraBil) === String(fraTekst))) konflikter.push({ k: navn, bil: String(fraBil), tekst: String(fraTekst) });
      return fraBil || fraTekst || '';
    }
    var km = vaelg('km', car.km != null && car.km !== '' ? fmtKm(car.km) : '', r.km || '', function (a, b) { return digits(a) === digits(b); });
    // Fra nummerpladeopslaget (gemt på bilen som extra.dmr): motorkraft, døre, motorstørrelse, karrosseri, sæder
    var d = dmrAf(car), dHk = hkFraKw(d.engine_power), dLiter = literFraCcm(d.engine_volume);
    var dDoere = /^[1-9]$/.test(String(d.doors)) ? String(d.doors) : '';
    // hk: AutoDesktops tal vinder, hvis det kun afviger med 1 (omregningen fra kW runder forskelligt)
    var hk = r.hk && dHk && Math.abs(Number(r.hk) - Number(dHk)) <= 1 ? r.hk : vaelg('hk', dHk, r.hk || '');
    var doere = vaelg('doere', dDoere, r.doere || '');
    var f = {
      v: V,
      navn: car.model || r.navn || '', motor: r.motor || dLiter, variant: car.variant && !/\d[,.]\d/.test(car.variant) ? car.variant : (r.variant || car.variant || ''),
      hk: hk, doere: doere, gear: r.gear || '',
      karrosseri: typeof d.chassis_type === 'string' ? d.chassis_type.toLowerCase().slice(0, 30) : '', saeder: Number(d.seats) >= 6 && Number(d.seats) <= 9 ? String(d.seats) : '',
      braendstof: vaelg('braendstof', car.fuel ? String(car.fuel).toLowerCase() : '', r.braendstof || '', function (a, b) { return a.indexOf(b) >= 0 || b.indexOf(a) >= 0; }),
      km: km, forstereg: mmyyyy(car.firstReg), prodaar: '', modelaar: car.year ? String(car.year) : '',
      farve: car.color && car.color !== '-' ? car.color : '', ejere: '', synet: mmyyyy(car.nextInspection) || r.synet || '', noegler: '',
      rem: r.rem || '', remkm: '', service: '', daek: '',
      engros: !!r.engros, formidling: false,
      dokRoegfri: false, dokNysynet: false, dokIngenSkader: false, dokVelholdt: false,
      kort: '', udstyr: sortEquip(udstyrBil.length ? udstyrBil : r.udstyr).join('\n'),
      // fejl fra BÅDE Bilarkiv og AutoDesktop-teksten: en kendt fejl må aldrig forsvinde stille (købeloven)
      fejl: unik(fejlBil.concat(r.fejl)).join('\n'), hvem: '', bekraeftet: '',
      // til kontrollen (vises ikke i annoncen)
      reg: car.reg || '', pris: car.listPrice || '',
      udstyrEgen: udstyrPoster.filter(function (i) { return i.source === 'egen'; }).map(function (i) { return i.name; }),
      udstyrKendt: udstyrBil.concat(r.fuld, r.udstyr),
      konflikter: konflikter
    };
    fraGennemgang(f, items, r);
    // Udstyr, som AutoDesktop-teksten nævner, men som ikke står i bilens udstyrsliste: spørg i stedet for at gætte
    f.udstyrTekst = udstyrBil.length ? sortEquip(r.udstyr.concat(r.fuld)).filter(function (x) { return score(x) < 99 && !iListe(x, udstyrBil); }) : [];
    if (r.doereTitel && r.doereTekst && r.doereTitel !== r.doereTekst) konflikter.push({ k: 'doere', bil: r.doereTitel + ' (AutoDesktops titel)', tekst: r.doereTekst + ' (AutoDesktops tekst)' });
    if (f.modelaar && f.forstereg && year(f.forstereg) !== f.modelaar) f.aarUenig = true;
    return f;
  }

  // ---------- teksten ----------
  function gearOrd(g) { return /^aut/i.test(g || '') ? 'automatisk' : /^man/i.test(g || '') ? 'manuel' : String(g || '').toLowerCase(); }
  function remLinje(f) {
    if (f.rem === 'kaede') return 'Motor med kæde (ingen tandrem)';
    if (f.rem === 'remskiftet') return 'Tandrem skiftet' + (f.remkm ? ' ved ' + f.remkm : '');
    if (f.rem === 'ikkeskiftet') return 'Tandrem ikke skiftet' + (f.remkm ? ' (' + f.remkm + ')' : '');
    return '';
  }
  function serviceLinje(f) {
    return f.service === 'fuld' ? 'Fuld servicehistorik' : f.service === 'delvis' ? 'Delvis servicehistorik' : f.service === 'ingen' ? 'Ingen servicehistorik' : '';
  }
  function udstyrTilAnnonce(f) { return sortEquip(lines(f.udstyr).concat(lines(f.bekraeftet))).filter(function (x) { return !maaBekraeftes(x, f); }).slice(0, MAX_UDSTYR); }

  function titel(f, now) {
    // Står motor eller variant allerede i modelnavnet (fx "VW Polo Comfortline 1.2 TSI"), skrives de ikke igen
    var nl = norm(f.navn).replace(/\./g, ',');
    var navn = [f.navn].concat([f.motor, f.variant].filter(function (x) { return x && nl.indexOf(norm(x).replace(/\./g, ',')) < 0; }), [f.doere ? f.doere + '-dørs' : '']).filter(Boolean).join(' ');
    var fordele = [], mdr = maanederTil(f.synet, now);
    if (f.ejere === '1') fordele.push('1 ejer');
    if (f.service === 'fuld') fordele.push('fuld servicehistorik');
    if (mdr !== null && mdr >= 12) fordele.push('synet til ' + f.synet);
    if (f.rem === 'remskiftet') fordele.push('ny tandrem');
    if (udstyrTilAnnonce(f).some(function (x) { return /anhængertræk/i.test(x); })) fordele.push('anhængertræk');
    if (digits(f.km) && Number(digits(f.km)) < 100000) fordele.push(fmtKm(f.km) + ' km');
    return navn + (fordele.length ? ' - ' + fordele.slice(0, 2).join(', ') : '');
  }

  /** "Kort fortalt": dine egne linjer først, så fakta fra felterne og altid én kendt fejl (3-5 linjer). */
  function kortFortalt(f, now) {
    var egne = unik(lines(f.kort).map(stripBullet)), auto = [], fejl = unik(lines(f.fejl).map(stripBullet)), mdr = maanederTil(f.synet, now);
    if (f.ejere === '1') auto.push('Kun haft 1 ejer');
    var s = serviceLinje(f); if (s && f.service !== 'ingen') auto.push(s);
    var rl = remLinje(f); if (rl && f.rem !== 'ikkeskiftet') auto.push(rl);
    if (mdr !== null && mdr >= 6) auto.push('Synet til ' + f.synet);
    if (f.noegler && Number(f.noegler) >= 2) auto.push(f.noegler + ' nøgler følger med');
    // kun rigtige salgsargumenter (træk, klima, sædevarme, fartpilot, navigation, sensorer, nøglefri, alu, lys) – ikke isofix og centrallås
    var top = udstyrTilAnnonce(f).filter(function (x) { return score(x) <= 8; }).slice(0, 2); if (top.length) auto.push('Med ' + top.map(function (x, i) { return i ? x.toLowerCase() : x.toLowerCase(); }).join(' og '));
    var out = egne.concat(auto).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    var harFejl = fejl.length && out.some(function (x) { return fejl.some(function (y) { return norm(x).indexOf(norm(y)) >= 0; }); });
    var max = fejl.length && !harFejl ? MAX_KORT - 1 : MAX_KORT;
    out = out.slice(0, max);
    if (fejl.length && !harFejl) out.push('Kendt fejl: ' + fejl[0].charAt(0).toLowerCase() + fejl[0].slice(1) + (fejl.length > 1 ? ' (se alle herunder)' : ''));
    return out;
  }

  /** Samme linje to gange (fx samme fejl fra Bilarkiv og fra AutoDesktop-teksten) skrives kun én gang. */
  function unik(l) { var set = {}; return l.filter(function (x) { var k = norm(x); if (!k || set[k]) return false; set[k] = 1; return true; }); }
  function fakta(f) {
    var l = [];
    if (f.forstereg) l.push(['1. indregistrering', f.forstereg]);
    if (f.prodaar && f.prodaar !== year(f.forstereg)) l.push(['Produktionsår', f.prodaar]);
    if (digits(f.km)) l.push(['Kilometer', fmtKm(f.km) + ' km']);
    var motor = [f.motor, f.hk ? f.hk + ' hk' : ''].filter(Boolean).join(', ');
    if (motor) l.push(['Motor', motor]);
    if (f.gear) l.push(['Gear', gearOrd(f.gear)]);
    if (f.braendstof) l.push(['Brændstof', String(f.braendstof).toLowerCase()]);
    if (f.doere) l.push(['Døre', f.doere]);
    if (f.karrosseri) l.push(['Karrosseri', String(f.karrosseri).toLowerCase()]);
    if (f.saeder) l.push(['Sæder', f.saeder]);
    if (f.farve && f.farve !== '-') l.push(['Farve', String(f.farve).toLowerCase()]);
    if (f.ejere) l.push(['Ejere', f.ejere]);
    if (f.synet) l.push(['Næste syn', f.synet]);
    if (f.noegler) l.push(['Nøgler', f.noegler]);
    var rl = remLinje(f); if (rl) l.push(['Tandrem/kæde', rl.charAt(0).toLowerCase() + rl.slice(1)]);
    var s = serviceLinje(f); if (s) l.push(['Service', s.charAt(0).toLowerCase() + s.slice(1)]);
    if (f.daek) l.push(['Dæk', f.daek]);
    return l;
  }

  /** Den færdige annoncetekst. mode: 'bilinfo' (ren tekst) eller 'social' (Facebook/TikTok, enkelte emojis). */
  function build(f, mode, now) {
    f = f || {};
    var social = mode === 'social';
    var B = social ? '• ' : '- ';
    var dele = [titel(f, now)];
    var tillid = f.formidling ? FORMIDLING : f.engros ? ENGROS : TILLID;
    dele.push((social ? (f.engros ? 'ℹ️ ' : '✅ ') : '') + tillid);
    var kort = kortFortalt(f, now);
    if (kort.length) dele.push((social ? '👉 ' : '') + 'Kort fortalt\n' + kort.map(function (x) { return B + x; }).join('\n'));
    var fk = fakta(f);
    if (fk.length) dele.push((social ? '📋 ' : '') + 'Fakta\n' + fk.map(function (p) { return B + p[0] + ': ' + p[1]; }).join('\n'));
    var u = udstyrTilAnnonce(f);
    if (u.length) dele.push((social ? '🔧 ' : '') + 'Udstyr\n' + u.map(function (x) { return B + x; }).join('\n'));
    var fejl = unik(lines(f.fejl).map(stripBullet));
    if (fejl.length) dele.push((social ? '⚠️ ' : '') + 'Kendte fejl og brugsspor\n' + fejl.map(function (x) { return B + cap(x); }).join('\n'));
    if (String(f.hvem || '').trim() && !f.engros) dele.push('Hvem passer den til\n' + String(f.hvem).trim());
    var bund = f.engros ? BUND_ENGROS : BUND;
    dele.push(social ? [bund[0], '📍 ' + ADR, '📞 60 99 25 85 (man-fre 8-18, lør-søn 12-16)', '🌐 h-auto.dk'].join('\n') : bund.join('\n'));
    return dele.join('\n\n');
  }

  // ---------- kontrollen ----------
  var EMOJI = /[\uD83C-\uD83E][\uDC00-\uDFFF]|[☀-➿]|️|[⬀-⯿]/;
  var FORBUDT = [
    [/årgang/i, 'Ordet "årgang" må ikke bruges. Skriv "1. indregistrering" (og "produktionsår", hvis det afviger).'],
    [/kr\.?\s*\/\s*md|kr\.?\s*pr\.?\s*(md|måned)|om måneden|månedlig ydelse|\bydelse\b|\brente\b|\båop\b|finansier/i, 'Ingen tekst om finansiering eller kr. pr. måned (markedsføringslovens § 18), før du slår det til.'],
    [/før-?pris|\bnu kun\b|\bspar\s+\d|\bspar\s+kr|\bgratis\b|\+\s*levering|plus levering|ekskl\.?\s*levering|ex\.?\s*levering/i, 'Ingen før/nu-pris, "spar", "gratis" eller "+ levering".'],
    [/forbehold for|tastefejl/i, 'Fjern "forbehold for tastefejl".'],
    [/\boplev|stilfuld|gå glip|hit the road|perfekt som|bil nr\.? 2|nye eventyr|ikke kørt træt|pålidelig bil|uden bekymringer/i, 'Kliché, som ikke må bruges.'],
    [/denhalv/i, 'Stavefejl: "Denhalv" (skal være "Den halvårlige").'],
    [/\bperfekt/i, '"Perfekt" må ikke bruges.'],
    [/ingen fejl|fejlfri/i, '"Ingen fejl" må ikke bruges.'],
    [/garanti/i, '"Garanti" må ikke bruges (bilen har reklamationsret efter købeloven, ikke garanti).']
  ];
  // Ord, der kun må bruges, hvis et felt dokumenterer dem (regel 11)
  var DOKORD = [
    [/fuld servicehistorik|fuldt servicehistorik/i, function (f) { return f.service === 'fuld'; }, '"fuld servicehistorik" kræver, at Service er sat til fuld servicehistorik.'],
    [/ny tandrem|nyskiftet tandrem|tandrem(men)? (er )?skiftet/i, function (f) { return f.rem === 'remskiftet'; }, '"Tandrem skiftet" kræver, at feltet Kæde/tandrem siger det.'],
    [/ingen skader|skadefri/i, function (f) { return f.dokIngenSkader; }, '"Ingen skader" kræver, at AutoProff-rapporten dokumenterer det (sæt kryds).'],
    [/\b1\.? ejer|første ejer|\bén ejer|\b1 ejer/i, function (f) { return f.ejere === '1'; }, '"1 ejer" kræver, at Ejere er 1.'],
    [/nysynet/i, function (f) { return f.dokNysynet; }, '"Nysynet" kræver dokumentation (sæt kryds).'],
    [/røgfri/i, function (f) { return f.dokRoegfri; }, '"Røgfri" kræver dokumentation (sæt kryds).'],
    [/velholdt/i, function (f) { return f.dokVelholdt; }, '"Velholdt" kræver dokumentation (sæt kryds).']
  ];
  var FORBRUGER = /familiebil|første bil|pendlerbil|til dig, der|drømmebil|billig at køre i|prøvetur|reklamationsret efter købeloven|2 års reklamationsret/i;
  var VERSAL_OK = /^(ISOFIX|LED|USB|DAB|ABS|ESP|CVR|DMR|NCAP|WLTP|NEDC|AUX|GPS|TSI|TDI|MPI|DSG|CVT|EV|PHEV|AWD|4WD|SUV)$/;

  function check(text, f, mode, now) {
    f = f || {};
    var out = [], set = {};
    function add(lvl, msg) { if (!set[msg]) { set[msg] = 1; out.push({ lvl: lvl, msg: msg }); } }
    text = String(text || '');
    var social = mode === 'social';
    var egne = lines(f.kort).concat(lines(f.fejl), lines(f.hvem), lines(f.daek)).map(norm);
    var alle = text.split('\n');
    var faste = BUND.concat(BUND_ENGROS, [TILLID, ENGROS, FORMIDLING]).map(norm);
    var kmF = digits(f.km), aarOk = [year(f.forstereg), f.prodaar, year(f.synet)].filter(Boolean), datoOk = [f.forstereg, f.synet].filter(Boolean);
    var sektion = '';
    var seen = {};
    alle.forEach(function (l0) {
      var l = l0.trim(); if (!l) { sektion = ''; return; }
      var n = norm(l);
      if (/^(udstyr|kendte fejl|kort fortalt|fakta|hvem passer|vigtigste udstyr|det får du)/i.test(stripBullet(l)) && stripBullet(l).length < 40) { sektion = /udstyr|det får du/.test(n) ? 'udstyr' : n.replace(/[^a-zæøå ]/g, '').split(' ')[0]; return; }
      if (n.length > 3 && seen[n]) add('fejl', 'Linjen står to gange: "' + stripBullet(l) + '"');
      seen[n] = 1;
      var egen = egne.indexOf(n) >= 0 || egne.some(function (e) { return e.length > 8 && n.indexOf(e) >= 0; });
      var fast = faste.indexOf(n) >= 0 || /60 99 25 85|5771 stenstrup/i.test(l);
      if (sektion === 'udstyr') {
        var ux = stripBullet(l);
        if (!erUdstyr(omdoeb(ux))) add('fejl', 'Ikke udstyr i udstyrslisten: "' + ux + '"');
        else if (f.udstyrKendt && f.udstyrKendt.length && !iListe(ux, f.udstyrKendt) && !iListe(ux, lines(f.bekraeftet))) add('advarsel', '"' + ux + '" står ikke i bilens udstyrsliste (Bilarkiv/AutoDesktop). Tjek, at bilen har det.');
      }
      if (fast || egen) return;
      var m, re;
      re = /(\d{1,3}(?:[.\s]\d{3})+|\d{4,7})\s*km\b(?!\s*\/)/gi;
      while ((m = re.exec(l))) { if (digits(m[1]) !== kmF) add('fejl', 'Km i teksten (' + m[1].trim() + ') passer ikke med feltet (' + (fmtKm(kmF) || 'tomt') + ').'); }
      re = /(\d{2,4})\s*(hk|hp)\b/gi;
      while ((m = re.exec(l))) { if (m[1] !== digits(f.hk)) add('fejl', 'Hk i teksten (' + m[1] + ') passer ikke med feltet (' + (f.hk || 'tomt') + ').'); }
      re = /\b(\d)\s*-?\s*(døre|dørs|d)\b/gi;
      while ((m = re.exec(l))) { if (m[1] !== String(f.doere)) add('fejl', 'Døre i teksten (' + m[1] + ') passer ikke med feltet (' + (f.doere || 'tomt') + ').'); }
      var udenDato = l;
      re = /\b(\d{1,2})[\/.-](\d{4})\b/g;
      while ((m = re.exec(l))) { var d = ('0' + m[1]).slice(-2) + '/' + m[2]; if (datoOk.indexOf(d) < 0) add('fejl', 'Datoen ' + m[0] + ' passer ikke med 1. indregistrering eller syn.'); }
      udenDato = udenDato.replace(/\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4}\b|\b\d{1,2}[\/.-]\d{4}\b/g, '');
      re = /\b(19[5-9]\d|20[0-4]\d)\b/g;
      while ((m = re.exec(udenDato))) { if (aarOk.indexOf(m[1]) < 0) add('fejl', 'Årstallet ' + m[1] + ' passer ikke med 1. indregistrering (' + (f.forstereg || 'tomt') + ')' + (f.prodaar ? ' eller produktionsår (' + f.prodaar + ')' : '') + '.'); }
      if (/\d+\s*g\/km/i.test(l)) add('fejl', 'CO2 skal ikke stå i teksten (Bilbasen viser det selv fra felterne, og det kan ikke tjekkes her).');
      if (/\d+\s*km\/t/i.test(l)) add('fejl', 'Tophastighed skal ikke stå i teksten (står i Bilbasens felter).');
      if (/\d+(,\d+)?\s*km\/l/i.test(l)) add('fejl', 'Km/l skal ikke stå i teksten (står i Bilbasens felter).');
      re = /(\d{1,3}(?:\.\d{3})+|\d{3,})\s*kr\b/gi;
      while ((m = re.exec(l))) { if (digits(m[1]) !== digits(f.pris)) add('fejl', 'Beløbet ' + m[0] + ' kan ikke tjekkes mod felterne (fx ejerafgift står i Bilbasens felter).'); }
      if (f.gear && /^man/i.test(f.gear) && /automatgear|automatgearkasse|automatisk gear|gear:\s*automatisk|\bdsg\b|\bcvt\b/i.test(l)) add('fejl', 'Teksten siger automatgear, men feltet siger manuel.');
      if (f.gear && /^aut/i.test(f.gear) && /manuel(t)? gear|manuel gearkasse|gear:\s*manuel/i.test(l)) add('fejl', 'Teksten siger manuel, men feltet siger automatgear.');
      if (f.braendstof && /\bdiesel/i.test(l) && !/diesel/i.test(f.braendstof)) add('fejl', 'Teksten siger diesel, men feltet siger ' + f.braendstof + '.');
      if (f.braendstof && /\bbenzin/i.test(l) && /^diesel|^el$/i.test(f.braendstof)) add('fejl', 'Teksten siger benzin, men feltet siger ' + f.braendstof + '.');
    });
    FORBUDT.forEach(function (p) { if (p[0].test(text)) add('fejl', p[1]); });
    DOKORD.forEach(function (p) { if (p[0].test(text) && !p[1](f)) add('fejl', p[2]); });
    if (/!{2,}/.test(text) || (text.match(/!/g) || []).length > 2) add('fejl', 'For mange udråbstegn.');
    if (/\*\*|__|^\s*#{1,6}\s|`/m.test(text)) add('fejl', 'Markdown (** eller #) vises som rå tegn på DBA. Fjern det.');
    if (/<\/?[a-z][^>]*>/i.test(text)) add('fejl', 'HTML-koder må ikke stå i teksten.');
    if (!social && EMOJI.test(text)) add('fejl', 'Emojis hører ikke til i Bilinfo-teksten (Bilbasen, DBA, Biltorvet). Brug Facebook/TikTok-udgaven til dem.');
    var versaler = (text.match(/[A-ZÆØÅ]{5,}/g) || []).filter(function (w) { return !VERSAL_OK.test(w) && String(f.motor + ' ' + f.variant).indexOf(w) < 0; });
    if (versaler.length) add('fejl', 'Skriv med normale store og små bogstaver, ikke VERSALER (' + versaler.slice(0, 3).join(', ') + ').');
    var regs = text.match(/\b[A-ZÆØÅ]{2}\s?\d{2}\s?\d{3}\b/g) || [];
    regs.forEach(function (r) { if (r.replace(/\s/g, '') === String(f.reg || '').replace(/\s/g, '')) add('advarsel', 'Bilens nummerplade står i teksten (' + r + '). Den skifter ved salg: fjern den gerne.'); else add('fejl', 'Et andet reg.nr. står i teksten (' + r + '). Er det et gammelt reg.nr.? Fjern det.'); });
    // dyrt udstyr, der ikke er bekræftet (fx navigation på Citigo Ambition)
    BEKRAEFT_TEKST.forEach(function (p) {
      if (p[1].test(text) && maaBekraeftes(p[0], f)) add('fejl', 'Bekræft udstyr: "' + p[0] + '" står i teksten, men du har ikke bekræftet, at bilen har det.');
    });
    // forbruger eller engros
    if (f.formidling) { /* formidling: rør ikke (Oliver 2/12-26) */ }
    else if (f.engros) {
      if (text.indexOf(ENGROS) < 0 && !/kun til cvr|cvr-registreret/i.test(text)) add('fejl', 'Engros-annoncen mangler linjen: "' + ENGROS + '"');
      else if (!/uden reklamationsret/i.test(text)) add('fejl', 'Engros-annoncen skal sige "uden reklamationsret".');
      var fm = text.match(FORBRUGER); if (fm) add('fejl', 'Forbrugerord i en engros-annonce: "' + fm[0] + '".');
    } else {
      if (text.indexOf(TILLID) < 0) add('fejl', 'Linjen om pris og reklamationsret mangler: "' + TILLID + '"');
      var em = text.match(/engros|\bcvr\b|uden reklamationsret|som beset|som den står/i); if (em) add('fejl', '"' + em[0] + '" må ikke stå i en annonce til private.');
    }
    if (text.indexOf('60 99 25 85') < 0) add('advarsel', 'Telefonnummeret mangler i bunden.');
    var max = Number(f.maxTegn || 0); if (max && text.length > max) add('fejl', 'Teksten er ' + text.length + ' tegn. Grænsen er ' + max + '.');
    return out;
  }

  /** "Spørg Oliver": det, der mangler eller er uenigt. Appen gætter aldrig. */
  function ask(f, now) {
    f = f || {};
    var a = [];
    function q(k, msg) { a.push({ k: k, msg: msg }); }
    (f.konflikter || []).forEach(function (c) {
      var navn = { km: 'Km', braendstof: 'Brændstof', doere: 'Døre', hk: 'Hk' }[c.k] || c.k;
      if (/\(AutoDesktops titel\)/.test(c.bil)) q(c.k, navn + ': AutoDesktops titel siger ' + c.bil.replace(/ \(.*\)$/, '') + ', men teksten siger ' + c.tekst.replace(/ \(.*\)$/, '') + '. Hvad er rigtigt? Ret feltet.');
      else q(c.k, navn + ': ' + (c.k === 'hk' || c.k === 'doere' ? 'Nummerpladeopslaget' : 'Bilarkiv') + ' siger ' + c.bil + ', AutoDesktop-teksten siger ' + c.tekst + '. Hvad er rigtigt? Ret feltet.');
    });
    if (!f.navn) q('navn', 'Mærke og model mangler.');
    if (!digits(f.km)) q('km', 'Km mangler.');
    if (!f.forstereg) q('forstereg', '1. indregistrering (MM/ÅÅÅÅ) mangler. Den står i DMR/motorregistret.');
    if (!f.prodaar && (f.aarUenig || !f.modelaar)) q('prodaar', 'Hvad er produktionsåret?' + (f.aarUenig ? ' Bilarkiv siger årgang ' + f.modelaar + ', men 1. indregistrering er ' + f.forstereg + '.' : '') + ' Det står i DMR. Skal stå i annoncen, når det afviger.');
    if (!f.hk) q('hk', 'Hk mangler.');
    if (!f.doere) q('doere', 'Antal døre mangler.');
    if (!f.gear) q('gear', 'Manuel eller automatgear?');
    if (!f.braendstof) q('braendstof', 'Brændstof mangler.');
    if (!f.farve || f.farve === '-') q('farve', 'Hvilken farve har bilen? (Bilbasen viser "-" i dag.)');
    if (!f.ejere) q('ejere', 'Hvor mange ejere har bilen haft? (står i DMR/motorregistret)');
    if (!f.synet) q('synet', 'Hvornår skal bilen synes næste gang?');
    if (!f.service) q('service', 'Hvordan er servicehistorikken? (servicebog, fakturaer)' + (f.servicebog ? ' Ifølge gennemgangen følger servicebogen med – se, om den er fuld.' : ''));
    if (!f.rem) q('rem', 'Har motoren kæde eller tandrem, og er tandremmen skiftet?');
    (f.udstyrTekst || []).forEach(function (x) {
      if (!iListe(x, lines(f.udstyr)) && !iListe(x, lines(f.bekraeftet))) q('bekraeft:' + x, 'AutoDesktop-teksten nævner "' + x + '", men det står ikke i bilens udstyrsliste. Har bilen det? Tryk Bekræft, så kommer det med.');
    });
    if (!f.noegler) q('noegler', 'Hvor mange nøgler følger med?');
    if (!f.daek) q('daek', 'Hvordan er dækkene? (fx sommerdæk 5 mm, vinterdæk på fælge)');
    lines(f.udstyr).forEach(function (x) { if (maaBekraeftes(x, f)) q('bekraeft:' + omdoeb(x), 'Har bilen virkelig "' + omdoeb(x) + '"? Det står kun i AutoDesktop/DMR. Bekræft, så kommer det med i annoncen.'); });
    return a;
  }

  BA.ad = { V: V, TILLID: TILLID, ENGROS: ENGROS, FORMIDLING: FORMIDLING, BUND: BUND, analyse: analyse, sortEquip: sortEquip, omdoeb: omdoeb, prefill: prefill, build: build, check: check, ask: ask, kortFortalt: kortFortalt, titel: titel, mmyyyy: mmyyyy };
})();
