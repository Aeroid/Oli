// Oli – Lagerverwaltung für Olivenöl
// Daten liegen ausschließlich lokal in IndexedDB.

const SCHEMA_VERSION = 1;
const SICHERUNG_FORMAT = 'oli-sicherung';
const ERINNERUNG_TAGE = 30;

const $ = (sel, wurzel = document) => wurzel.querySelector(sel);
const inhalt = $('#inhalt');
const titelEl = $('#titel');
const zurueckEl = $('#zurueck');
const dialogEl = $('#dialog');

/* ---------- IndexedDB ---------- */

let dbVersprechen;
function db() {
  dbVersprechen ??= new Promise((ok, fehler) => {
    const anfrage = indexedDB.open('oli', 1);
    anfrage.onupgradeneeded = () => {
      const d = anfrage.result;
      d.createObjectStore('artikel', { keyPath: 'id' });
      const b = d.createObjectStore('bewegungen', { keyPath: 'id' });
      b.createIndex('artikelId', 'artikelId');
      d.createObjectStore('meta', { keyPath: 'schluessel' });
    };
    anfrage.onsuccess = () => ok(anfrage.result);
    anfrage.onerror = () => fehler(anfrage.error);
  });
  return dbVersprechen;
}

function alsVersprechen(anfrage) {
  return new Promise((ok, fehler) => {
    anfrage.onsuccess = () => ok(anfrage.result);
    anfrage.onerror = () => fehler(anfrage.error);
  });
}

async function transaktion(stores, modus, arbeit) {
  const d = await db();
  const tx = d.transaction(stores, modus);
  const ergebnis = await arbeit(tx);
  await new Promise((ok, fehler) => {
    tx.oncomplete = ok;
    tx.onerror = () => fehler(tx.error);
    tx.onabort = () => fehler(tx.error || new Error('Abgebrochen'));
  });
  return ergebnis;
}

const alle = (store) =>
  transaktion([store], 'readonly', (tx) => alsVersprechen(tx.objectStore(store).getAll()));
const holen = (store, id) =>
  transaktion([store], 'readonly', (tx) => alsVersprechen(tx.objectStore(store).get(id)));
const speichern = (store, wert) =>
  transaktion([store], 'readwrite', (tx) => { tx.objectStore(store).put(wert); });

async function bewegungenVon(artikelId) {
  return transaktion(['bewegungen'], 'readonly', (tx) =>
    alsVersprechen(tx.objectStore('bewegungen').index('artikelId').getAll(artikelId)));
}

async function artikelLoeschen(id) {
  const bewegungen = await bewegungenVon(id);
  await transaktion(['artikel', 'bewegungen'], 'readwrite', (tx) => {
    tx.objectStore('artikel').delete(id);
    for (const b of bewegungen) tx.objectStore('bewegungen').delete(b.id);
  });
}

async function metaLesen(schluessel) {
  return (await holen('meta', schluessel))?.wert;
}
const metaSchreiben = (schluessel, wert) => speichern('meta', { schluessel, wert });

/* ---------- Hilfen ---------- */

function neueId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

function esc(text) {
  return String(text ?? '').replace(/[&<>"']/g, (z) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[z]));
}

const anzahl = (n, eins, mehr) => `${n} ${n === 1 ? eins : mehr}`;

const zahlFormat =new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
const zahl = (n) => zahlFormat.format(n);
const liter = (n) => `${zahl(n)} l`;

function heute() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function datumText(iso) {
  if (!iso) return '';
  const [j, m, t] = iso.slice(0, 10).split('-');
  return `${t}.${m}.${j}`;
}

function dezimal(text) {
  if (text == null) return NaN;
  const s = String(text).trim().replace(/\s/g, '').replace(',', '.');
  return s === '' ? NaN : Number(s);
}

// Nur https-Adressen werden als Bild verwendet; das Bild wird verlinkt, nicht gespeichert.
function bildAdresse(text) {
  const s = String(text ?? '').trim();
  try {
    return new URL(s).protocol === 'https:' ? s : '';
  } catch {
    return '';
  }
}

function bildHtml(artikel, klasse) {
  const url = bildAdresse(artikel.bildUrl);
  return url
    ? `<img class="${klasse}" src="${esc(url)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">`
    : '';
}

function bestandAus(bewegungen) {
  return bewegungen.reduce((summe, b) => summe + (b.art === 'zugang' ? b.menge : -b.menge), 0);
}

function sortiereBewegungen(liste) {
  return liste.sort((a, b) =>
    b.datum.localeCompare(a.datum) || (b.erfasst || '').localeCompare(a.erfasst || ''));
}

const vergleich = new Intl.Collator('de', { sensitivity: 'base', numeric: true }).compare;

let meldungTimer;
function melden(text) {
  const el = $('#meldung');
  el.textContent = text;
  el.classList.add('sichtbar');
  clearTimeout(meldungTimer);
  meldungTimer = setTimeout(() => el.classList.remove('sichtbar'), 2600);
}

/* ---------- Dialoge ---------- */

function dialogOeffnen(html) {
  dialogEl.innerHTML = html;
  if (!dialogEl.open) dialogEl.showModal();
  return dialogEl;
}

function dialogSchliessen() {
  if (dialogEl.open) dialogEl.close();
}

// Tippen auf den abgedunkelten Hintergrund schließt den Dialog.
dialogEl.addEventListener('click', (e) => {
  if (e.target !== dialogEl) return;
  const r = dialogEl.getBoundingClientRect();
  const innen = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  if (!innen) dialogSchliessen();
});

function bestaetigen({ titel, text = '', ja = 'OK', gefahr = false }) {
  return new Promise((ok) => {
    const d = dialogOeffnen(`
      <h2>${esc(titel)}</h2>
      <p class="untertitel">${esc(text)}</p>
      <div class="knopf-stapel">
        <button type="button" class="knopf ${gefahr ? 'knopf-gefahr voll' : ''}" data-antwort="ja">${esc(ja)}</button>
        <button type="button" class="knopf knopf-zweit" data-antwort="nein">Abbrechen</button>
      </div>`);
    const fertig = (wert) => { d.removeEventListener('close', beiSchliessen); dialogSchliessen(); ok(wert); };
    const beiSchliessen = () => ok(false);
    d.addEventListener('close', beiSchliessen, { once: true });
    d.querySelector('[data-antwort="ja"]').onclick = () => fertig(true);
    d.querySelector('[data-antwort="nein"]').onclick = () => fertig(false);
  });
}

/* ---------- Buchen ---------- */

async function buchungOeffnen(artikelId, art = 'zugang') {
  const artikel = await holen('artikel', artikelId);
  if (!artikel) return;
  const bestand = bestandAus(await bewegungenVon(artikelId));

  const d = dialogOeffnen(`
    <form id="buchung" novalidate>
      <h2>${esc(artikel.bezeichnung)}</h2>
      <p class="untertitel">Bestand: ${zahl(bestand)} × ${liter(artikel.gebindeLiter)}</p>
      <div class="art-wahl" role="radiogroup" aria-label="Art">
        <label><input type="radio" name="art" value="zugang" ${art === 'zugang' ? 'checked' : ''}><span class="zugang">+ Zugang</span></label>
        <label><input type="radio" name="art" value="abgang" ${art === 'abgang' ? 'checked' : ''}><span class="abgang">− Abgang</span></label>
      </div>
      <div class="feld">
        <span>Anzahl Gebinde</span>
        <div class="zaehler">
          <button type="button" data-schritt="-1" aria-label="Weniger">−</button>
          <input name="menge" type="text" inputmode="numeric" pattern="[0-9]*" value="1" aria-label="Anzahl">
          <button type="button" data-schritt="1" aria-label="Mehr">+</button>
        </div>
      </div>
      <div class="feld-paar">
        <label class="feld"><span>Datum</span><input name="datum" type="date" value="${heute()}" required></label>
        <label class="feld"><span>Notiz</span><input name="notiz" type="text" placeholder="z. B. Empfänger" autocomplete="off"></label>
      </div>
      <p class="banner" id="buchung-fehler" hidden></p>
      <button type="submit" class="knopf knopf-breit" id="buchen">Buchen</button>
    </form>`);

  const form = d.querySelector('#buchung');
  const mengeEl = form.elements.menge;
  const knopf = form.querySelector('#buchen');
  const fehlerEl = form.querySelector('#buchung-fehler');

  const aktualisieren = () => {
    const istZugang = form.elements.art.value === 'zugang';
    knopf.className = `knopf knopf-breit ${istZugang ? 'knopf-zugang' : 'knopf-abgang'}`;
    knopf.textContent = istZugang ? 'Zugang buchen' : 'Abgang buchen';
    fehlerEl.hidden = true;
  };
  aktualisieren();
  form.addEventListener('change', aktualisieren);

  form.querySelectorAll('[data-schritt]').forEach((b) => {
    b.onclick = () => {
      const n = Math.max(1, (parseInt(mengeEl.value, 10) || 0) + Number(b.dataset.schritt));
      mengeEl.value = n;
      fehlerEl.hidden = true;
    };
  });

  form.onsubmit = async (e) => {
    e.preventDefault();
    const menge = parseInt(mengeEl.value, 10);
    const art = form.elements.art.value;
    const datum = form.elements.datum.value || heute();
    const fehler = (text) => { fehlerEl.textContent = text; fehlerEl.hidden = false; };
    if (!Number.isInteger(menge) || menge < 1) return fehler('Bitte eine Anzahl ab 1 eingeben.');
    if (art === 'abgang' && menge > bestand) {
      return fehler(`Nicht genug Bestand: nur ${zahl(bestand)} Gebinde vorrätig.`);
    }
    await speichern('bewegungen', {
      id: neueId(),
      artikelId,
      datum,
      art,
      menge,
      notiz: form.elements.notiz.value.trim(),
      erfasst: new Date().toISOString(),
    });
    dialogSchliessen();
    melden(`${art === 'zugang' ? 'Zugang' : 'Abgang'}: ${menge} × ${artikel.bezeichnung}`);
    zeichnen();
  };
}

async function bewegungZeigen(id) {
  const b = await holen('bewegungen', id);
  if (!b) return;
  const artikel = await holen('artikel', b.artikelId);
  const d = dialogOeffnen(`
    <h2>${b.art === 'zugang' ? 'Zugang' : 'Abgang'}</h2>
    <p class="untertitel">${esc(artikel?.bezeichnung)}</p>
    <dl class="eigenschaften karte" style="margin-bottom:18px">
      <dt>Datum</dt><dd>${datumText(b.datum)}</dd>
      <dt>Menge</dt><dd>${zahl(b.menge)} Gebinde${artikel ? ` (${liter(b.menge * artikel.gebindeLiter)})` : ''}</dd>
      ${b.notiz ? `<dt>Notiz</dt><dd>${esc(b.notiz)}</dd>` : ''}
    </dl>
    <div class="knopf-stapel">
      <button type="button" class="knopf knopf-gefahr" data-loeschen>Buchung löschen</button>
      <button type="button" class="knopf knopf-zweit" data-schliessen>Schließen</button>
    </div>`);
  d.querySelector('[data-schliessen]').onclick = dialogSchliessen;
  d.querySelector('[data-loeschen]').onclick = async () => {
    const ja = await bestaetigen({
      titel: 'Buchung löschen?',
      text: 'Der Bestand wird entsprechend neu berechnet.',
      ja: 'Löschen',
      gefahr: true,
    });
    if (!ja) return;
    await transaktion(['bewegungen'], 'readwrite', (tx) => { tx.objectStore('bewegungen').delete(id); });
    melden('Buchung gelöscht');
    zeichnen();
  };
}

/* ---------- Ansichten ---------- */

function kopf(titel, zurueck) {
  titelEl.textContent = titel;
  document.title = titel === 'Oli' ? 'Oli' : `${titel} – Oli`;
  zurueckEl.hidden = !zurueck;
  zurueckEl.onclick = () => { location.hash = zurueck; };
}

function tabMarkieren(tab) {
  document.querySelectorAll('.leiste-link[data-tab]').forEach((a) => {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

async function sicherungFaellig(anzahlArtikel) {
  if (!anzahlArtikel) return false;
  const letzte = await metaLesen('letzteSicherung');
  if (!letzte) return true;
  return Date.now() - new Date(letzte).getTime() > ERINNERUNG_TAGE * 86400000;
}

const flascheSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 2h4v3l1.5 2.5V21a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V7.5L10 5z"/><path d="M8.5 12h7"/></svg>';

async function ansichtUebersicht() {
  kopf('Oli');
  tabMarkieren('bestand');

  const [artikel, bewegungen] = await Promise.all([alle('artikel'), alle('bewegungen')]);
  const bestaende = new Map();
  for (const b of bewegungen) {
    bestaende.set(b.artikelId, (bestaende.get(b.artikelId) || 0) + (b.art === 'zugang' ? b.menge : -b.menge));
  }

  if (!artikel.length) {
    inhalt.innerHTML = `
      <div class="leer">
        ${flascheSvg}
        <h2>Noch kein Öl im Lager</h2>
        <p class="leise">Lege den ersten Artikel an, zum Beispiel eine Sorte oder einen Jahrgang.</p>
        <p><a class="knopf" href="#/neu">Artikel anlegen</a></p>
        <p class="klein leise">Du hast eine Sicherung? <a href="#/daten">Hier importieren</a>.</p>
      </div>`;
    return;
  }

  const faellig = await sicherungFaellig(artikel.length);
  artikel.sort((x, y) => vergleich(x.bezeichnung, y.bezeichnung));

  let summeLiter = 0;
  let summeGebinde = 0;
  for (const a of artikel) {
    const n = bestaende.get(a.id) || 0;
    summeGebinde += n;
    summeLiter += n * a.gebindeLiter;
  }

  const karte = (a) => {
    const n = bestaende.get(a.id) || 0;
    return `
      <li class="karte artikel">
        <a class="artikel-link ${bildAdresse(a.bildUrl) ? 'mit-bild' : ''}" href="#/artikel/${encodeURIComponent(a.id)}">
          ${bildHtml(a, 'artikel-bild')}
          <div>
          <div class="artikel-name">${esc(a.bezeichnung)}</div>
          <div class="artikel-info">${liter(a.gebindeLiter)} je Gebinde</div>
          <div class="artikel-bestand"><strong>${zahl(n)}</strong> Gebinde · ${liter(n * a.gebindeLiter)}</div>
          </div>
        </a>
        <div class="schnell">
          <button type="button" class="schnell-knopf plus" data-buchen="zugang" data-id="${esc(a.id)}" aria-label="Zugang ${esc(a.bezeichnung)}">+</button>
          <button type="button" class="schnell-knopf minus" data-buchen="abgang" data-id="${esc(a.id)}" aria-label="Abgang ${esc(a.bezeichnung)}">−</button>
        </div>
      </li>`;
  };

  inhalt.innerHTML = `
    ${faellig ? `
      <div class="banner">
        <strong>Zeit für eine Sicherung</strong>
        <span>Die letzte Sicherung ist über ${ERINNERUNG_TAGE} Tage her oder fehlt noch. Ohne Sicherung gehen die Daten verloren, wenn Oli vom Home-Bildschirm gelöscht wird.</span>
        <button type="button" class="knopf knopf-klein" data-sichern>Jetzt sichern</button>
      </div>` : ''}
    <p class="leise klein">
      Gesamt: ${zahl(summeGebinde)} Gebinde · ${liter(summeLiter)}
    </p>
    <ul class="liste">${artikel.map(karte).join('')}</ul>`;

  inhalt.onclick = (e) => {
    const knopf = e.target.closest('[data-buchen]');
    if (knopf) buchungOeffnen(knopf.dataset.id, knopf.dataset.buchen);
    if (e.target.closest('[data-sichern]')) jsonExportieren();
  };
}

async function ansichtArtikel(id) {
  const artikel = await holen('artikel', id);
  if (!artikel) { location.replace('#/'); return; }
  kopf(artikel.bezeichnung, '#/');
  tabMarkieren('bestand');

  const bewegungen = sortiereBewegungen(await bewegungenVon(id));
  const bestand = bestandAus(bewegungen);

  // Reihenfolge wie in der Übersicht, damit man durch alle Artikel blättern kann.
  const reihe = (await alle('artikel')).sort((x, y) => vergleich(x.bezeichnung, y.bezeichnung));
  const pos = reihe.findIndex((a) => a.id === id);
  nachbarn = { vor: reihe[pos - 1]?.id, nach: reihe[pos + 1]?.id };
  const pfeil = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

  inhalt.innerHTML = `
    <div class="blaettern">
      <button type="button" data-blaettern="-1" aria-label="Vorheriger Artikel" ${nachbarn.vor ? '' : 'disabled'}>${pfeil('M15 5l-7 7 7 7')}</button>
      <span>${pos + 1} / ${reihe.length}</span>
      <button type="button" data-blaettern="1" aria-label="Nächster Artikel" ${nachbarn.nach ? '' : 'disabled'}>${pfeil('M9 5l7 7-7 7')}</button>
    </div>
    ${bildHtml(artikel, 'detail-bild')}
    <h2 class="detail-name">${esc(artikel.bezeichnung)}</h2>
    <div class="karte bestand-gross">
      <div class="zahl">${zahl(bestand)}</div>
      <div class="einheit">Gebinde à ${liter(artikel.gebindeLiter)} · ${liter(bestand * artikel.gebindeLiter)}</div>
    </div>

    <div class="knopf-reihe" style="margin-top:12px">
      <button type="button" class="knopf knopf-zugang" data-buchen="zugang">+ Zugang</button>
      <button type="button" class="knopf knopf-abgang" data-buchen="abgang">− Abgang</button>
    </div>

    <h2 class="abschnitt-titel">Angaben</h2>
    <dl class="karte eigenschaften">
      <dt>Gebinde</dt><dd>${liter(artikel.gebindeLiter)}</dd>
      ${artikel.notiz ? `<dt>Notiz</dt><dd>${esc(artikel.notiz).replace(/\n/g, '<br>')}</dd>` : ''}
    </dl>
    <p><a class="knopf knopf-zweit knopf-breit" href="#/bearbeiten/${encodeURIComponent(id)}">Bearbeiten</a></p>

    <h2 class="abschnitt-titel">Verlauf</h2>
    ${bewegungen.length ? `
      <ul class="karte verlauf">
        ${bewegungen.map((b) => `
          <li>
            <button type="button" data-bewegung="${esc(b.id)}">
              <span>${datumText(b.datum)}</span>
              <span class="menge ${b.art}">${b.art === 'zugang' ? '+' : '−'}${zahl(b.menge)}</span>
              ${b.notiz ? `<span class="notiz">${esc(b.notiz)}</span>` : ''}
            </button>
          </li>`).join('')}
      </ul>` : '<p class="leise">Noch keine Buchungen.</p>'}`;

  inhalt.onclick = (e) => {
    const blaettern = e.target.closest('[data-blaettern]');
    if (blaettern) blaetternZu(Number(blaettern.dataset.blaettern));
    const knopf = e.target.closest('[data-buchen]');
    if (knopf) buchungOeffnen(id, knopf.dataset.buchen);
    const zeile = e.target.closest('[data-bewegung]');
    if (zeile) bewegungZeigen(zeile.dataset.bewegung);
  };
}

async function ansichtFormular(id) {
  const artikel = id ? await holen('artikel', id) : null;
  if (id && !artikel) { location.replace('#/'); return; }
  kopf(artikel ? 'Bearbeiten' : 'Neuer Artikel', artikel ? `#/artikel/${encodeURIComponent(id)}` : '#/');
  tabMarkieren(null);

  const a = artikel || {};

  inhalt.innerHTML = `
    <form id="artikel-form" novalidate>
      <label class="feld"><span>Bezeichnung</span>
        <input name="bezeichnung" type="text" required value="${esc(a.bezeichnung)}" placeholder="z. B. Picual Ernte 2026" autocomplete="off" enterkeyhint="next">
      </label>
      <div class="${artikel ? '' : 'feld-paar'}">
        <label class="feld"><span>Gebinde (Liter)</span>
          <input name="gebindeLiter" type="text" inputmode="decimal" list="gebinde-liste" required value="${a.gebindeLiter != null ? esc(zahl(a.gebindeLiter)) : ''}" placeholder="z. B. 0,75" autocomplete="off">
        </label>
        ${artikel ? '' : `
        <label class="feld"><span>Anfangsbestand</span>
          <input name="anfang" type="text" inputmode="numeric" pattern="[0-9]*" placeholder="optional" autocomplete="off">
        </label>`}
      </div>
      <datalist id="gebinde-liste">
        <option value="0,25"><option value="0,5"><option value="0,75"><option value="1"><option value="2"><option value="2,5"><option value="5">
      </datalist>
      <label class="feld"><span>Notiz</span>
        <textarea name="notiz" rows="3">${esc(a.notiz)}</textarea>
      </label>
      <label class="feld"><span>Bild-Adresse</span>
        <input name="bildUrl" type="url" inputmode="url" value="${esc(a.bildUrl)}" placeholder="optional, https://…" autocomplete="off" autocapitalize="off" spellcheck="false">
      </label>
      <p class="banner" id="form-fehler" hidden></p>
      <button type="submit" class="knopf knopf-breit">${artikel ? 'Speichern' : 'Anlegen'}</button>
      ${artikel ? `
        <hr class="trenner">
        <button type="button" class="knopf knopf-gefahr knopf-breit" data-loeschen>Artikel löschen</button>` : ''}
    </form>`;

  const form = $('#artikel-form');
  const fehlerEl = $('#form-fehler');
  if (!artikel) form.elements.bezeichnung.focus();

  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = form.elements;
    const fehler = (text, feld) => {
      fehlerEl.textContent = text;
      fehlerEl.hidden = false;
      feld?.focus();
    };
    const bezeichnung = f.bezeichnung.value.trim();
    const gebindeLiter = dezimal(f.gebindeLiter.value);
    const anfang = f.anfang ? (f.anfang.value.trim() === '' ? 0 : Number(f.anfang.value.trim())) : 0;

    if (!bezeichnung) return fehler('Bitte eine Bezeichnung eingeben.', f.bezeichnung);
    if (!(gebindeLiter > 0)) return fehler('Bitte die Gebindegröße in Litern angeben, z. B. 0,75.', f.gebindeLiter);
    if (!(Number.isInteger(anfang) && anfang >= 0)) return fehler('Der Anfangsbestand muss eine ganze Zahl sein.', f.anfang);
    const bildUrl = f.bildUrl.value.trim();
    if (bildUrl && !bildAdresse(bildUrl)) return fehler('Die Bild-Adresse muss mit https:// beginnen.', f.bildUrl);

    const jetzt = new Date().toISOString();
    const daten = {
      ...a,
      id: a.id || neueId(),
      bezeichnung,
      gebindeLiter,
      notiz: f.notiz.value.trim(),
      bildUrl,
      angelegt: a.angelegt || jetzt,
      geaendert: jetzt,
    };
    // Felder früherer Versionen, werden nicht mehr verwendet
    delete daten.lagerort;
    delete daten.mindestbestand;
    await transaktion(['artikel', 'bewegungen'], 'readwrite', (tx) => {
      tx.objectStore('artikel').put(daten);
      if (anfang > 0) {
        tx.objectStore('bewegungen').put({
          id: neueId(), artikelId: daten.id, datum: heute(), art: 'zugang',
          menge: anfang, notiz: 'Anfangsbestand', erfasst: jetzt,
        });
      }
    });
    melden(artikel ? 'Gespeichert' : 'Artikel angelegt');
    location.replace(`#/artikel/${encodeURIComponent(daten.id)}`);
  };

  const loeschenKnopf = form.querySelector('[data-loeschen]');
  if (loeschenKnopf) {
    loeschenKnopf.onclick = async () => {
      const zahlBuchungen = (await bewegungenVon(id)).length;
      const ja = await bestaetigen({
        titel: `„${artikel.bezeichnung}“ löschen?`,
        text: zahlBuchungen ? `Dabei ${zahlBuchungen === 1 ? 'wird' : 'werden'} auch ${anzahl(zahlBuchungen, 'Buchung', 'Buchungen')} gelöscht.` : 'Der Artikel hat keine Buchungen.',
        ja: 'Endgültig löschen',
        gefahr: true,
      });
      if (!ja) return;
      await artikelLoeschen(id);
      melden('Artikel gelöscht');
      location.replace('#/');
    };
  }
}

async function ansichtDaten() {
  kopf('Daten');
  tabMarkieren('daten');

  const [artikel, bewegungen, letzte] = await Promise.all([
    alle('artikel'), alle('bewegungen'), metaLesen('letzteSicherung'),
  ]);
  let dauerhaft = null;
  try { dauerhaft = await navigator.storage?.persisted?.(); } catch { /* egal */ }
  const faellig = await sicherungFaellig(artikel.length);

  inhalt.innerHTML = `
    <h2 class="abschnitt-titel">Sichern</h2>
    <p class="${faellig ? '' : 'leise'}" ${faellig ? 'style="color:var(--abgang)"' : ''}>
      Letzte Sicherung: ${letzte ? new Date(letzte).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'noch keine'}
    </p>
    <div class="knopf-stapel">
      <button type="button" class="knopf" data-aktion="json">Sicherung exportieren (JSON)</button>
      <div class="knopf-reihe">
        <button type="button" class="knopf knopf-zweit" data-aktion="csv-bestand">Bestand (CSV)</button>
        <button type="button" class="knopf knopf-zweit" data-aktion="csv-bewegungen">Bewegungen (CSV)</button>
      </div>
    </div>
    <p class="klein leise">Die JSON-Sicherung enthält alle Daten und lässt sich wieder importieren. Die CSV-Dateien sind für eine Tabellenkalkulation gedacht.</p>

    <h2 class="abschnitt-titel">Wiederherstellen</h2>
    <button type="button" class="knopf knopf-zweit knopf-breit" data-aktion="import">Sicherung importieren …</button>
    <input type="file" id="import-datei" accept=".json,application/json" hidden>

    <h2 class="abschnitt-titel">Auf diesem Gerät</h2>
    <dl class="karte eigenschaften">
      <dt>Artikel</dt><dd>${artikel.length}</dd>
      <dt>Buchungen</dt><dd>${bewegungen.length}</dd>
      <dt>Speicher</dt><dd>${dauerhaft === true ? 'dauerhaft' : dauerhaft === false ? 'nicht dauerhaft zugesichert' : 'unbekannt'}</dd>
    </dl>
    <p class="klein leise">Die Daten liegen nur auf diesem Gerät. Wird Oli vom Home-Bildschirm gelöscht, sind sie weg. Deshalb regelmäßig sichern.</p>`;

  const dateiEl = $('#import-datei');
  inhalt.onclick = (e) => {
    const aktion = e.target.closest('[data-aktion]')?.dataset.aktion;
    if (aktion === 'json') jsonExportieren();
    if (aktion === 'csv-bestand') csvBestand();
    if (aktion === 'csv-bewegungen') csvBewegungen();
    if (aktion === 'import') dateiEl.click();
  };
  dateiEl.onchange = async () => {
    const datei = dateiEl.files[0];
    dateiEl.value = '';
    if (datei) importVorschau(datei);
  };
}

/* ---------- Export ---------- */

async function teilen(datei) {
  if (navigator.canShare?.({ files: [datei] })) {
    try {
      await navigator.share({ files: [datei], title: datei.name });
      return true;
    } catch (fehler) {
      if (fehler.name === 'AbortError') return false;
      // Andere Fehler: auf Download ausweichen.
    }
  }
  const url = URL.createObjectURL(datei);
  const link = Object.assign(document.createElement('a'), { href: url, download: datei.name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return true;
}

async function jsonExportieren() {
  const [artikel, bewegungen] = await Promise.all([alle('artikel'), alle('bewegungen')]);
  const sicherung = {
    format: SICHERUNG_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    exportiertAm: new Date().toISOString(),
    artikel,
    bewegungen,
  };
  const datei = new File([JSON.stringify(sicherung, null, 2)], `oli-sicherung-${heute()}.json`,
    { type: 'application/json' });
  if (await teilen(datei)) {
    await metaSchreiben('letzteSicherung', sicherung.exportiertAm);
    melden('Sicherung erstellt');
    zeichnen();
  }
}

function csvZeile(werte) {
  return werte.map((w) => {
    const s = typeof w === 'number' ? zahl(w).replace(/\./g, '') : String(w ?? '');
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(';');
}

function csvDatei(name, kopfzeile, zeilen) {
  const text = '﻿' + [csvZeile(kopfzeile), ...zeilen.map(csvZeile)].join('\r\n') + '\r\n';
  return new File([text], name, { type: 'text/csv' });
}

async function csvBestand() {
  const [artikel, bewegungen] = await Promise.all([alle('artikel'), alle('bewegungen')]);
  const zeilen = artikel.sort((x, y) => vergleich(x.bezeichnung, y.bezeichnung)).map((a) => {
    const n = bestandAus(bewegungen.filter((b) => b.artikelId === a.id));
    return [a.bezeichnung, a.gebindeLiter, n, n * a.gebindeLiter, a.notiz];
  });
  await teilen(csvDatei(`oli-bestand-${heute()}.csv`,
    ['Bezeichnung', 'Gebinde (l)', 'Bestand (Gebinde)', 'Bestand (l)', 'Notiz'],
    zeilen));
}

async function csvBewegungen() {
  const [artikel, bewegungen] = await Promise.all([alle('artikel'), alle('bewegungen')]);
  const nachId = new Map(artikel.map((a) => [a.id, a]));
  const zeilen = sortiereBewegungen(bewegungen).reverse().map((b) => {
    const a = nachId.get(b.artikelId);
    return [datumText(b.datum), a?.bezeichnung ?? '(gelöscht)', b.art === 'zugang' ? 'Zugang' : 'Abgang',
      b.menge, a ? b.menge * a.gebindeLiter : '', b.notiz];
  });
  await teilen(csvDatei(`oli-bewegungen-${heute()}.csv`,
    ['Datum', 'Artikel', 'Art', 'Menge (Gebinde)', 'Menge (l)', 'Notiz'], zeilen));
}

/* ---------- Import ---------- */

function sicherungPruefen(daten) {
  if (!daten || typeof daten !== 'object') throw new Error('Die Datei enthält keine gültigen Daten.');
  if (daten.format !== SICHERUNG_FORMAT) throw new Error('Das ist keine Oli-Sicherung.');
  if (typeof daten.schemaVersion !== 'number' || daten.schemaVersion > SCHEMA_VERSION) {
    throw new Error('Die Sicherung stammt aus einer neueren Version von Oli. Bitte Oli zuerst aktualisieren.');
  }
  if (!Array.isArray(daten.artikel) || !Array.isArray(daten.bewegungen)) {
    throw new Error('Die Sicherung ist unvollständig.');
  }
  const artikel = daten.artikel.filter((a) =>
    a && typeof a.id === 'string' && typeof a.bezeichnung === 'string' && Number(a.gebindeLiter) > 0)
    .map(({ lagerort, mindestbestand, ...a }) => ({
      ...a,
      gebindeLiter: Number(a.gebindeLiter),
      bildUrl: bildAdresse(a.bildUrl),
    }));
  const bewegungen = daten.bewegungen.filter((b) =>
    b && typeof b.id === 'string' && typeof b.artikelId === 'string'
    && (b.art === 'zugang' || b.art === 'abgang')
    && Number.isFinite(Number(b.menge)) && Number(b.menge) > 0
    && /^\d{4}-\d{2}-\d{2}/.test(b.datum || ''))
    .map((b) => ({ ...b, menge: Number(b.menge) }));
  const verworfen = daten.artikel.length - artikel.length + daten.bewegungen.length - bewegungen.length;
  return { artikel, bewegungen, verworfen, exportiertAm: daten.exportiertAm };
}

async function importVorschau(datei) {
  let sicherung;
  try {
    sicherung = sicherungPruefen(JSON.parse(await datei.text()));
  } catch (fehler) {
    const text = fehler instanceof SyntaxError ? 'Die Datei ist kein gültiges JSON.' : fehler.message;
    dialogOeffnen(`
      <h2>Import nicht möglich</h2>
      <p class="untertitel">${esc(text)}</p>
      <button type="button" class="knopf knopf-breit" data-schliessen>OK</button>`)
      .querySelector('[data-schliessen]').onclick = dialogSchliessen;
    return;
  }

  const [vorhandeneArtikel, vorhandeneBewegungen] = await Promise.all([alle('artikel'), alle('bewegungen')]);
  const artikelIds = new Map(vorhandeneArtikel.map((a) => [a.id, a]));
  const bewegungIds = new Set(vorhandeneBewegungen.map((b) => b.id));
  const neueArtikel = sicherung.artikel.filter((a) => !artikelIds.has(a.id)).length;
  const neuereArtikel = sicherung.artikel.filter((a) => {
    const alt = artikelIds.get(a.id);
    return alt && (a.geaendert || '') > (alt.geaendert || '');
  }).length;
  const neueBewegungen = sicherung.bewegungen.filter((b) => !bewegungIds.has(b.id)).length;

  const d = dialogOeffnen(`
    <h2>Sicherung importieren</h2>
    <p class="untertitel">${esc(datei.name)}${sicherung.exportiertAm ? ` · vom ${datumText(sicherung.exportiertAm)}` : ''}</p>
    <table class="vorschau">
      <tr><th></th><th>Datei</th><th>Gerät</th></tr>
      <tr><th>Artikel</th><td>${sicherung.artikel.length}</td><td>${vorhandeneArtikel.length}</td></tr>
      <tr><th>Buchungen</th><td>${sicherung.bewegungen.length}</td><td>${vorhandeneBewegungen.length}</td></tr>
    </table>
    ${sicherung.verworfen ? `<p class="banner">${anzahl(sicherung.verworfen, 'fehlerhafter Eintrag wird', 'fehlerhafte Einträge werden')} übersprungen.</p>` : ''}
    <p class="klein leise"><strong>Zusammenführen:</strong> fügt ${anzahl(neueArtikel, 'neuen Artikel', 'neue Artikel')} und ${anzahl(neueBewegungen, 'neue Buchung', 'neue Buchungen')} hinzu${neuereArtikel ? ` und aktualisiert ${anzahl(neuereArtikel, 'Artikel', 'Artikel')}` : ''}. Vorhandenes bleibt erhalten.</p>
    <p class="klein leise"><strong>Ersetzen:</strong> löscht alle Daten auf diesem Gerät und übernimmt die Sicherung.</p>
    <div class="knopf-stapel">
      <button type="button" class="knopf" data-modus="zusammenfuehren">Zusammenführen</button>
      <button type="button" class="knopf knopf-gefahr" data-modus="ersetzen">Ersetzen</button>
      <button type="button" class="knopf knopf-zweit" data-modus="abbrechen">Abbrechen</button>
    </div>`);

  d.onclick = async (e) => {
    const modus = e.target.closest('[data-modus]')?.dataset.modus;
    if (!modus) return;
    d.onclick = null;
    if (modus === 'abbrechen') return dialogSchliessen();
    if (modus === 'ersetzen') {
      const ja = await bestaetigen({
        titel: 'Alle Daten ersetzen?',
        text: `${anzahl(vorhandeneArtikel.length, 'Artikel', 'Artikel')} und ${anzahl(vorhandeneBewegungen.length, 'Buchung', 'Buchungen')} auf diesem Gerät werden gelöscht.`,
        ja: 'Ersetzen',
        gefahr: true,
      });
      if (!ja) return;
    }
    await importAusfuehren(sicherung, modus, artikelIds, bewegungIds);
    dialogSchliessen();
    melden('Import abgeschlossen');
    location.hash = '#/';
    zeichnen();
  };
}

async function importAusfuehren(sicherung, modus, artikelIds, bewegungIds) {
  await transaktion(['artikel', 'bewegungen'], 'readwrite', (tx) => {
    const as = tx.objectStore('artikel');
    const bs = tx.objectStore('bewegungen');
    if (modus === 'ersetzen') {
      as.clear();
      bs.clear();
      sicherung.artikel.forEach((a) => as.put(a));
      sicherung.bewegungen.forEach((b) => bs.put(b));
      return;
    }
    for (const a of sicherung.artikel) {
      const alt = artikelIds.get(a.id);
      if (!alt || (a.geaendert || '') > (alt.geaendert || '')) as.put(a);
    }
    for (const b of sicherung.bewegungen) {
      if (!bewegungIds.has(b.id)) bs.put(b);
    }
  });
}

/* ---------- Blättern in der Detailansicht ---------- */

// Nachbarartikel der geöffneten Detailansicht; null in allen anderen Ansichten.
let nachbarn = null;
// Richtung, aus der die nächste Detailansicht hereingleitet (1 = von rechts, -1 = von links).
let einflug = 0;
const bewegungReduziert = matchMedia('(prefers-reduced-motion: reduce)');

function blaetternZu(schritt) {
  const ziel = schritt > 0 ? nachbarn?.nach : nachbarn?.vor;
  if (!ziel) return;
  const weiter = () => {
    einflug = schritt;
    location.replace(`#/artikel/${encodeURIComponent(ziel)}`);
  };
  if (bewegungReduziert.matches) return weiter();
  inhalt.style.transition = 'transform .16s ease-in, opacity .16s ease-in';
  inhalt.style.transform = `translateX(${schritt > 0 ? -35 : 35}%)`;
  inhalt.style.opacity = '0';
  setTimeout(weiter, 160);
}

function einflugAnwenden() {
  const richtung = einflug;
  einflug = 0;
  if (!richtung || bewegungReduziert.matches) {
    inhalt.style.transition = '';
    inhalt.style.transform = '';
    inhalt.style.opacity = '';
    return;
  }
  inhalt.style.transition = 'none';
  inhalt.style.transform = `translateX(${richtung > 0 ? 35 : -35}%)`;
  inhalt.style.opacity = '0';
  inhalt.getBoundingClientRect(); // Ausgangslage festschreiben
  inhalt.style.transition = 'transform .22s ease-out, opacity .22s ease-out';
  inhalt.style.transform = '';
  inhalt.style.opacity = '';
}

let wisch = null;
inhalt.addEventListener('touchstart', (e) => {
  wisch = null;
  if (!nachbarn || e.touches.length !== 1) return;
  const t = e.touches[0];
  wisch = { x: t.clientX, y: t.clientY, dx: 0, richtung: null };
}, { passive: true });

inhalt.addEventListener('touchmove', (e) => {
  if (!wisch) return;
  const t = e.touches[0];
  const dx = t.clientX - wisch.x;
  const dy = t.clientY - wisch.y;
  if (!wisch.richtung) {
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
    wisch.richtung = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'waagerecht' : 'senkrecht';
  }
  if (wisch.richtung !== 'waagerecht') return;
  e.preventDefault();
  const moeglich = dx < 0 ? nachbarn?.nach : nachbarn?.vor;
  wisch.dx = moeglich ? dx : dx / 4; // am Anfang und Ende der Liste nur federn
  inhalt.style.transition = 'none';
  inhalt.style.transform = `translateX(${wisch.dx}px)`;
}, { passive: false });

function wischEnde() {
  if (!wisch) return;
  const { dx, richtung } = wisch;
  wisch = null;
  if (richtung !== 'waagerecht') return;
  const schritt = dx < 0 ? 1 : -1;
  const moeglich = schritt > 0 ? nachbarn?.nach : nachbarn?.vor;
  if (moeglich && Math.abs(dx) > Math.min(80, inhalt.clientWidth / 4)) {
    blaetternZu(schritt);
  } else {
    inhalt.style.transition = 'transform .2s ease-out';
    inhalt.style.transform = '';
  }
}
inhalt.addEventListener('touchend', wischEnde);
inhalt.addEventListener('touchcancel', wischEnde);

document.addEventListener('keydown', (e) => {
  if (!nachbarn || dialogEl.open || menueEl.open || e.target.closest?.('input, textarea, select')) return;
  if (e.key === 'ArrowLeft') blaetternZu(-1);
  if (e.key === 'ArrowRight') blaetternZu(1);
});

/* ---------- Burgermenü ---------- */

const menueEl = $('#menue');
menueEl.tabIndex = -1;

// Kurzform für die kompakte Liste: „natives Bio-Olivenöl extra“ → „Bio“.
function kurzname(name) {
  return name.replace(/\s*natives\s+(Bio-)?Olivenöl\S*\s+extra/i, (_, bio) => (bio ? ' Bio' : ''));
}

async function menueOeffnen() {
  const [artikel, bewegungen] = await Promise.all([alle('artikel'), alle('bewegungen')]);
  const bestaende = new Map();
  for (const b of bewegungen) {
    bestaende.set(b.artikelId, (bestaende.get(b.artikelId) || 0) + (b.art === 'zugang' ? b.menge : -b.menge));
  }
  artikel.sort((x, y) => vergleich(x.bezeichnung, y.bezeichnung));
  const aktuell = location.hash.match(/^#\/artikel\/(.+)$/)?.[1];
  const aktuelleId = aktuell ? decodeURIComponent(aktuell) : null;
  let summeGebinde = 0;
  let summeLiter = 0;
  for (const a of artikel) {
    const n = bestaende.get(a.id) || 0;
    summeGebinde += n;
    summeLiter += n * a.gebindeLiter;
  }

  menueEl.innerHTML = `
    <div class="menue-kopf">
      <div>
        <h2>Alle Produkte</h2>
        <p>${zahl(summeGebinde)} Gebinde · ${liter(summeLiter)}</p>
      </div>
      <button type="button" data-zu aria-label="Schließen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    </div>
    ${artikel.length ? `
      <ul class="menue-liste">
        ${artikel.map((a) => {
          const n = bestaende.get(a.id) || 0;
          return `
            <li><a href="#/artikel/${encodeURIComponent(a.id)}" ${a.id === aktuelleId ? 'aria-current="page"' : ''}>
              <span class="menue-name">${esc(kurzname(a.bezeichnung))}</span>
              <span class="menue-menge"><strong>${zahl(n)}</strong><span>${liter(n * a.gebindeLiter)}</span></span>
            </a></li>`;
        }).join('')}
      </ul>` : '<p class="leer leise">Noch keine Artikel.</p>'}`;

  if (!menueEl.open) menueEl.showModal();
  menueEl.focus();
  menueEl.scrollTop = 0;
  menueEl.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
}

function menueSchliessen() {
  if (menueEl.open) menueEl.close();
}

$('#menue-knopf').addEventListener('click', () => {
  dialogSchliessen();
  menueOeffnen();
});

menueEl.addEventListener('click', (e) => {
  if (e.target.closest('[data-zu]')) return menueSchliessen();
  const link = e.target.closest('a[href]');
  if (link) {
    // Gleicher Artikel: nur schließen. Sonst schließt der hashchange-Handler das Menü.
    if (link.getAttribute('href') === location.hash) menueSchliessen();
    return;
  }
  if (e.target === menueEl) {
    const r = menueEl.getBoundingClientRect();
    if (e.clientX < r.left) menueSchliessen(); // Tipp auf den abgedunkelten Bereich
  }
});

/* ---------- Navigation ---------- */

let zeichnenLaeuft = Promise.resolve();
function zeichnen() {
  zeichnenLaeuft = zeichnenLaeuft.then(async () => {
    const teile = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
    nachbarn = null;
    try {
      if (teile[0] === 'artikel' && teile[1]) await ansichtArtikel(teile[1]);
      else if (teile[0] === 'bearbeiten' && teile[1]) await ansichtFormular(teile[1]);
      else if (teile[0] === 'neu') await ansichtFormular(null);
      else if (teile[0] === 'daten') await ansichtDaten();
      else await ansichtUebersicht();
    } catch (fehler) {
      console.error(fehler);
      inhalt.innerHTML = `<div class="leer"><h2>Da ging etwas schief</h2><p class="leise">${esc(fehler.message)}</p></div>`;
    }
    einflugAnwenden();
  });
  return zeichnenLaeuft;
}

window.addEventListener('hashchange', () => {
  dialogSchliessen();
  menueSchliessen();
  zeichnen().then(() => window.scrollTo(0, 0));
});

/* ---------- Start ---------- */

async function speicherAnfragen() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch { /* nicht unterstützt */ }
}

function serviceWorkerEinrichten() {
  if (!('serviceWorker' in navigator)) return;
  const hinweis = $('#update-hinweis');
  let neuGeladen = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (neuGeladen) return;
    neuGeladen = true;
    location.reload();
  });

  navigator.serviceWorker.register('sw.js').then((reg) => {
    const anbieten = (worker) => {
      hinweis.hidden = false;
      $('#update-laden').onclick = () => worker.postMessage({ typ: 'aktivieren' });
    };
    if (reg.waiting && navigator.serviceWorker.controller) anbieten(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const neu = reg.installing;
      neu?.addEventListener('statechange', () => {
        if (neu.state === 'installed' && navigator.serviceWorker.controller) anbieten(neu);
      });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch((fehler) => console.warn('Service Worker nicht registriert:', fehler));
}

speicherAnfragen();
serviceWorkerEinrichten();
zeichnen();
