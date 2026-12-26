// scripts/legal-content.ts
// Text of the privacy policy, "What we store" and terms of use pages, in English, German and
// Arabic. `scripts/build-legal.ts` turns it into static pages in `public/legal/`.
// These are drafts, not legal advice: have them reviewed before launch (plan, Phase 9).

export type Lang = 'en' | 'de' | 'ar';
export type PageId = 'privacy' | 'storage' | 'terms';

/** The controller. */
export const OPERATOR = 'Mundooo';
/** Contact for privacy requests. Empty until the operator supplies one. */
export const CONTACT_EMAIL = '';
export const LAST_UPDATED = '2026-12-14';
export const REPO_URL = 'https://github.com/MundoSDL/gravitymap';

export interface Section {
  h: string;
  /** HTML. `{op}`, `{contact}`, `{storage}`, `{terms}`, `{privacy}`, `{recipients}`, `{repo}` are filled in. */
  body: string;
}

export interface LangContent {
  name: string;
  dir: 'ltr' | 'rtl';
  titles: Record<PageId, string>;
  back: string;
  updated: string;
  contactMissing: string;
  privacy: Section[];
  recipientCols: [string, string, string, string];
  regions: Record<'EU' | 'CH' | 'US', string>;
  onOpen: string;
  purposes: Record<string, string>;
  storageIntro: string;
  storageCols: [string, string, string, string];
  storageWhere: Record<'localStorage' | 'indexedDB', string>;
  storageItems: Record<string, string>;
  untilCleared: string;
  /** `{n}` is the number of days. */
  cacheRefresh: string;
  clearH: string;
  clearBody: string;
  clearBtn: string;
  clearConfirm: string;
  clearDone: string;
  noScript: string;
  terms: Section[];
}

export const CONTENT: Record<Lang, LangContent> = {
  en: {
    name: 'English',
    dir: 'ltr',
    titles: { privacy: 'Privacy policy', storage: 'What we store', terms: 'Terms of use' },
    back: 'Back to GravityMap',
    updated: 'Last updated',
    contactMissing: '(contact email to be added)',
    privacy: [
      {
        h: 'In short',
        body: '<ul><li>GravityMap sets <strong>no cookies</strong> of its own and has <strong>no analytics, tracking, advertising or accounts</strong>. One narrow exception from a service we use: where the site has switched on the optional bot check for parcel lookups in Germany and Luxembourg, Cloudflare may store a security cookie (see “What is processed”).</li><li>No personal data is sent to us. Your projects and settings are saved only in your own browser.</li><li>To show maps and data, your browser contacts the outside services listed below. They receive your IP address and what you ask for, such as a search or the area of your site.</li></ul>',
      },
      {
        h: 'Who is responsible',
        body: '<p>GravityMap is run by <strong>{op}</strong>, based in Jordan, who is the controller under the EU General Data Protection Regulation (GDPR). Contact: {contact}.</p>',
      },
      {
        h: 'What is processed, why, and on what legal basis',
        body: '<ul><li><strong>Data stored on your device:</strong> your current project (including sketch notes and placed 3D models), style presets, settings and caches of downloaded map data and weather records. It never leaves your browser. The full list is on <a href="{storage}">What we store</a>. Storing it is strictly necessary for the service you ask for, so no consent banner is needed (ePrivacy Directive Art. 5(3)).</li><li><strong>IP address and request details</strong> (time, browser, requested address): every web request reveals them to the server that answers it. Legal basis: providing the service you asked for (GDPR Art. 6(1)(b)) and our legitimate interest in running the site reliably and securely (Art. 6(1)(f)).</li><li><strong>Search text:</strong> when you search for a place, the text is sent to Photon and Nominatim.</li><li><strong>Location of your site:</strong> requests for map tiles, buildings, terrain, weather, imagery and parcels show which area you are studying.</li><li><strong>Bot check (optional; parcel lookups in Germany and Luxembourg only):</strong> this applies only where the site has switched the check on. If so, these lookups go through our proxy on Cloudflare, which first asks Cloudflare Turnstile to tell people from bots. Where it is off, none of this happens and challenges.cloudflare.com is not contacted. Turnstile runs in a frame from challenges.cloudflare.com and receives your IP address and browser details; it may store a cookie or similar item of its own, for security only. Cloudflare decides how, see its privacy policy. It is loaded only when such a lookup needs it, never when the app opens, and the result is kept in memory for ten minutes. Legal basis: our legitimate interest in keeping the proxy from being abused (GDPR Art. 6(1)(f)); the storage is strictly necessary for that security function (ePrivacy Directive Art. 5(3)).</li></ul><p>Only the map tiles for the opening view (OpenFreeMap) and the site itself (Cloudflare) are loaded before you do anything. Every other service is contacted only when you search, draw or load data.</p>',
      },
      {
        h: 'Who receives data',
        body: '{recipients}<p>Each service decides how long it keeps its server logs; see its own policy.</p><p>Links to donation pages (Donate menu, welcome screen, Help → About) are plain links: your browser contacts those sites only if you click one.</p>',
      },
      {
        h: 'Transfers outside the EU',
        body: '<p>Some services are based in the USA (marked above). These companies state that they protect transfers with the EU–US Data Privacy Framework or the EU standard contractual clauses; the details are in their policies. Switzerland, where Open-Meteo is based, has an EU adequacy decision. No personal data is sent to {op}.</p>',
      },
      {
        h: 'How long data is kept',
        body: '<ul><li>On your device: until you delete it with <strong>Clear my data</strong> (Project settings, or <a href="{storage}">What we store</a>) or with your browser settings. Map caches are refreshed after 7 to 365 days.</li><li>At the outside services: according to their own policies.</li></ul>',
      },
      {
        h: 'Your rights',
        body: '<p>Under the GDPR you have the right to access, rectification, erasure, restriction of processing, data portability, and to object to processing based on legitimate interest (Art. 15–21). You can also complain to a data protection supervisory authority, in particular in the EU country where you live or work.</p><p>Because {op} holds no data about you, you exercise most of these rights directly: <strong>Clear my data</strong> erases everything on your device, and exporting your project file gives you your data in a portable format. For server logs, contact the service concerned; we will help if you write to {contact}. If you are in Jordan, you also have rights under the Personal Data Protection Law (Law No. 24 of 2023).</p>',
      },
      {
        h: 'No automated decisions',
        body: '<p>There is no automated decision-making or profiling.</p>',
      },
      {
        h: 'Changes',
        body: '<p>If this policy changes, the date at the top changes and the change is noted in the <a href="{repo}/blob/main/CHANGELOG.md">changelog</a>. Anything that would need your consent, such as analytics, will not run until you have opted in.</p>',
      },
    ],
    recipientCols: ['Service', 'What for', 'Servers contacted', 'Based in'],
    regions: { EU: 'EU', CH: 'Switzerland', US: 'USA' },
    onOpen: 'contacted when the app opens',
    purposes: {
      hosting: 'Hosts the website',
      basemap: 'Base map tiles',
      aws: 'Buildings, roads and land use (Overture Maps); terrain heights; Sentinel-2 satellite data for the vegetation layer, if you turn it on',
      earthsearch: 'Finding the newest clear Sentinel-2 satellite scene, if you turn on the vegetation layer',
      planetary: 'Land cover data (ESA WorldCover) and Landsat surface temperature, if you turn on the land cover or surface temperature layer',
      weather: 'Historical weather and wind, the weather for the thermal comfort layer, and the ten-year rain, humidity and temperature record for the Rain and humidity panel',
      photon: 'Place search',
      nominatim: 'Place search (fallback)',
      esri: 'Satellite imagery, if you turn it on, and roof colours for the 3D buildings, if you turn them on',
      eox: 'Satellite imagery, if you choose it',
      rlp: 'Land parcels in Rhineland-Palatinate (Germany)',
      lux: 'Land parcels in Luxembourg',
      proxy: 'Forwards requests to services that need it',
      turnstile: 'Bot check before parcel lookups in Germany and Luxembourg go through the proxy, only where the site has switched it on',
    },
    storageIntro:
      '<p>GravityMap saves the following in your browser so your work is still there next time and map data does not have to be downloaded again. Nothing here is sent to us or used for tracking. Map caches are kept separately for each key prefix listed; “…” stands for the area or tile. Your undo history is kept in memory only while the page is open and is never saved.</p>',
    storageCols: ['Key', 'Where', 'What it holds and why', 'How long'],
    storageWhere: { localStorage: 'Local storage', indexedDB: 'IndexedDB' },
    storageItems: {
      welcome:
        'Remembers that you ticked “Don’t show again” on the welcome screen, and which release’s “What’s new” you last saw.',
      locale: 'The language you chose.',
      theme: 'The light or dark theme you chose.',
      roofColors: 'Whether the “Tint buildings with their roof colour” switch is on.',
      mapTerrain: 'Whether the terrain relief is shown in the 3D basemap, and how much it is exaggerated.',
      tour: 'Remembers that you finished or skipped the first-run tour, so it is not offered again.',
      project:
        'Your current project: site boundary, layers, style, sketch notes and settings, so it reopens where you left off.',
      projectLegacy: 'A project saved by an older version. Read once and replaced.',
      presets: 'Style presets you saved.',
      tiles: 'Downloaded buildings, roads and terrain tiles, so they load faster next time.',
      models: 'The 3D models you placed on the site (the files and where they stand).',
      parcels: 'Downloaded land parcels.',
      wind: 'Downloaded weather and wind data.',
      climate: 'Downloaded hourly weather for the thermal comfort layer, so it opens faster next time.',
      'climate-normals': 'Downloaded ten-year monthly weather record (rain, humidity, temperature) for the Rain and humidity panel and the report, so it opens faster next time.',
    },
    untilCleared: 'Until you clear it',
    cacheRefresh: 'Refreshed after {n} days; kept until you clear it',
    clearH: 'Clear my data',
    clearBody:
      '<p>This deletes everything in the table above from this browser. Export your project first if you want to keep it.</p>',
    clearBtn: 'Clear my data',
    clearConfirm:
      'Delete your project, presets, settings and map caches from this browser? This cannot be undone.',
    clearDone: 'Done. GravityMap data has been deleted from this browser.',
    noScript:
      'Clearing needs JavaScript. You can also use Project settings in GravityMap, or your browser’s site data settings.',
    terms: [
      {
        h: 'Free and open source',
        body: '<p>GravityMap is free to use and open source under the <a href="{repo}/blob/main/LICENSE">GNU Affero General Public License v3.0</a> (AGPL-3.0). The <a href="{repo}">source code</a> is public. It is run by {op}. You need no account.</p><p>The licence covers the code, not the brand. The name GravityMap, its logo and the gravity-map.com address are reserved by {op}; see the <a href="{repo}/blob/main/NOTICE">NOTICE</a> file. Drawings, models and reports you make with GravityMap belong to you.</p>',
      },
      {
        h: 'Voluntary support',
        body: '<p>GravityMap links to outside pages where you can support it with a donation. Donations are voluntary, are not payment for a service, and give no extra features, priority or rights. Those sites have their own terms and privacy policies.</p>',
      },
      {
        h: 'No warranty',
        body: '<p>GravityMap is provided “as is”, without warranty of any kind. It may contain errors, and the outside data services may be unavailable or change.</p>',
      },
      {
        h: 'Not surveyed data or professional advice',
        body: '<p>Maps, buildings, terrain, sun, shadow, wind and parcel data come from open sources and models. They are not surveyed or official data and may be incomplete or out of date. GravityMap does not replace professional, legal, surveying or engineering advice. Check anything you rely on, for example for permits, construction or contracts.</p>',
      },
      {
        h: 'Data licences',
        body: '<p>The map data keeps its own licences, for example ODbL (OpenStreetMap, Overture Maps) and CC BY 4.0 (Open-Meteo, Sentinel-2 imagery). When you publish drawings or models made with GravityMap, keep the attribution that GravityMap adds. The full list is in Help → About and in <a href="{repo}/blob/main/docs/LICENSES.md">LICENSES.md</a>.</p>',
      },
      {
        h: 'Fair use',
        body: '<p>Follow the usage policies of the services GravityMap uses. Do not use GravityMap for bulk downloading, scraping or automated mass requests.</p>',
      },
      {
        h: 'Limitation of liability',
        body: '<p>As far as the law allows, {op} is not liable for any damage arising from the use of GravityMap or its data. This does not limit liability that cannot be limited by law, such as for intent or gross negligence.</p>',
      },
      {
        h: 'Governing law',
        body: '<p>These terms are governed by the laws of the Hashemite Kingdom of Jordan. If you are a consumer, this does not take away the protection of the mandatory laws of the country where you live.</p>',
      },
      {
        h: 'Changes',
        body: '<p>If these terms change, the date at the top changes and the change is noted in the <a href="{repo}/blob/main/CHANGELOG.md">changelog</a>. Questions: {contact}. See also the <a href="{privacy}">privacy policy</a>.</p>',
      },
    ],
  },

  de: {
    name: 'Deutsch',
    dir: 'ltr',
    titles: {
      privacy: 'Datenschutzerklärung',
      storage: 'Was wir speichern',
      terms: 'Nutzungsbedingungen',
    },
    back: 'Zurück zu GravityMap',
    updated: 'Stand',
    contactMissing: '(Kontakt-E-Mail folgt)',
    privacy: [
      {
        h: 'Kurz gesagt',
        body: '<ul><li>GravityMap setzt <strong>selbst keine Cookies</strong> und nutzt <strong>keine Analyse, kein Tracking, keine Werbung und keine Konten</strong>. Eine enge Ausnahme durch einen genutzten Dienst: Wo die Website die optionale Bot-Prüfung für Flurstücksabfragen in Deutschland und Luxemburg eingeschaltet hat, kann Cloudflare ein Sicherheits-Cookie speichern (siehe „Was verarbeitet wird“).</li><li>Es werden keine personenbezogenen Daten an uns gesendet. Ihre Projekte und Einstellungen werden nur in Ihrem eigenen Browser gespeichert.</li><li>Um Karten und Daten anzuzeigen, verbindet sich Ihr Browser mit den unten genannten Diensten. Sie erhalten Ihre IP-Adresse und Ihre Anfrage, zum Beispiel eine Suche oder den Bereich Ihres Standorts.</li></ul>',
      },
      {
        h: 'Verantwortlicher',
        body: '<p>GravityMap wird von <strong>{op}</strong> mit Sitz in Jordanien betrieben, Verantwortlicher im Sinne der Datenschutz-Grundverordnung (DSGVO). Kontakt: {contact}.</p>',
      },
      {
        h: 'Welche Daten, wozu und auf welcher Rechtsgrundlage',
        body: '<ul><li><strong>Auf Ihrem Gerät gespeicherte Daten:</strong> Ihr aktuelles Projekt (auch Skizzennotizen und platzierte 3D-Modelle), Stilvorlagen, Einstellungen und Zwischenspeicher heruntergeladener Kartendaten und Wetteraufzeichnungen. Sie verlassen Ihren Browser nie. Die vollständige Liste steht unter <a href="{storage}">Was wir speichern</a>. Die Speicherung ist für den von Ihnen gewünschten Dienst unbedingt erforderlich, daher ist keine Einwilligung nötig (§ 25 Abs. 2 TDDDG, Art. 5 Abs. 3 ePrivacy-Richtlinie).</li><li><strong>IP-Adresse und Anfragedaten</strong> (Zeit, Browser, abgerufene Adresse): Jede Anfrage übermittelt sie an den antwortenden Server. Rechtsgrundlage: Erbringung des gewünschten Dienstes (Art. 6 Abs. 1 lit. b DSGVO) und unser berechtigtes Interesse an einem zuverlässigen und sicheren Betrieb (Art. 6 Abs. 1 lit. f DSGVO).</li><li><strong>Suchtext:</strong> Wenn Sie nach einem Ort suchen, geht der Text an Photon und Nominatim.</li><li><strong>Lage Ihres Standorts:</strong> Anfragen nach Kacheln, Gebäuden, Gelände, Wetter, Luftbildern und Flurstücken zeigen, welchen Bereich Sie untersuchen.</li><li><strong>Bot-Prüfung (optional; nur Flurstücksabfragen in Deutschland und Luxemburg):</strong> Das gilt nur, wo die Website die Prüfung eingeschaltet hat. Dann laufen diese Abfragen über unseren Proxy bei Cloudflare, der zuvor Cloudflare Turnstile prüfen lässt, ob ein Mensch oder ein Bot anfragt. Ist sie aus, geschieht nichts davon, und challenges.cloudflare.com wird nicht kontaktiert. Turnstile läuft in einem Frame von challenges.cloudflare.com und erhält Ihre IP-Adresse und Browserangaben; es kann ein eigenes Cookie oder einen ähnlichen Eintrag speichern, ausschließlich zur Sicherheit. Wie genau, entscheidet Cloudflare, siehe dessen Datenschutzerklärung. Die Prüfung wird nur geladen, wenn eine solche Abfrage sie braucht, nie beim Öffnen der App, und das Ergebnis bleibt zehn Minuten im Arbeitsspeicher. Rechtsgrundlage: unser berechtigtes Interesse, den Proxy vor Missbrauch zu schützen (Art. 6 Abs. 1 lit. f DSGVO); die Speicherung ist für diese Sicherheitsfunktion unbedingt erforderlich (§ 25 Abs. 2 TDDDG, Art. 5 Abs. 3 ePrivacy-Richtlinie).</li></ul><p>Vor Ihrer ersten Aktion werden nur die Website selbst (Cloudflare) und die Kartenkacheln der Startansicht (OpenFreeMap) geladen. Alle anderen Dienste werden erst kontaktiert, wenn Sie suchen, zeichnen oder Daten laden.</p>',
      },
      {
        h: 'Empfänger',
        body: '{recipients}<p>Wie lange ein Dienst seine Server-Protokolle aufbewahrt, regelt seine eigene Datenschutzerklärung.</p><p>Links zu Spendenseiten (Menü „Spenden“, Willkommensbildschirm, Hilfe → Über GravityMap) sind einfache Links: Ihr Browser kontaktiert diese Seiten nur, wenn Sie einen anklicken.</p>',
      },
      {
        h: 'Übermittlung in Drittländer',
        body: '<p>Einige Dienste haben ihren Sitz in den USA (oben gekennzeichnet). Diese Unternehmen geben an, Übermittlungen über das EU-US Data Privacy Framework oder EU-Standardvertragsklauseln abzusichern; Einzelheiten stehen in ihren Datenschutzerklärungen. Für die Schweiz, den Sitz von Open-Meteo, besteht ein Angemessenheitsbeschluss der EU. An {op} werden keine personenbezogenen Daten übermittelt.</p>',
      },
      {
        h: 'Speicherdauer',
        body: '<ul><li>Auf Ihrem Gerät: bis Sie sie mit <strong>Meine Daten löschen</strong> (Projekteinstellungen oder <a href="{storage}">Was wir speichern</a>) oder über Ihre Browsereinstellungen löschen. Kartenzwischenspeicher werden nach 7 bis 365 Tagen erneuert.</li><li>Bei den Diensten: gemäß deren eigenen Richtlinien.</li></ul>',
      },
      {
        h: 'Ihre Rechte',
        body: '<p>Nach der DSGVO haben Sie das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch gegen Verarbeitungen aufgrund berechtigter Interessen (Art. 15–21). Sie können sich außerdem bei einer Datenschutz-Aufsichtsbehörde beschweren, insbesondere in dem EU-Land, in dem Sie leben oder arbeiten.</p><p>Da {op} keine Daten über Sie speichert, können Sie die meisten Rechte selbst ausüben: <strong>Meine Daten löschen</strong> entfernt alles auf Ihrem Gerät, und der Export Ihrer Projektdatei liefert Ihre Daten in einem übertragbaren Format. Zu Server-Protokollen wenden Sie sich an den jeweiligen Dienst; wir helfen gern, schreiben Sie an {contact}. In Jordanien haben Sie zudem Rechte nach dem Datenschutzgesetz (Gesetz Nr. 24 von 2023).</p>',
      },
      {
        h: 'Keine automatisierten Entscheidungen',
        body: '<p>Es gibt keine automatisierte Entscheidungsfindung und kein Profiling.</p>',
      },
      {
        h: 'Änderungen',
        body: '<p>Ändert sich diese Erklärung, ändert sich das Datum oben, und die Änderung wird im <a href="{repo}/blob/main/CHANGELOG.md">Änderungsprotokoll</a> vermerkt. Alles, was eine Einwilligung erfordert, etwa Analyse, läuft erst nach Ihrer ausdrücklichen Zustimmung.</p>',
      },
    ],
    recipientCols: ['Dienst', 'Zweck', 'Kontaktierte Server', 'Sitz'],
    regions: { EU: 'EU', CH: 'Schweiz', US: 'USA' },
    onOpen: 'beim Öffnen der App kontaktiert',
    purposes: {
      hosting: 'Hostet die Website',
      basemap: 'Grundkarten-Kacheln',
      aws: 'Gebäude, Straßen und Landnutzung (Overture Maps); Geländehöhen; Sentinel-2-Satellitendaten für die Vegetationsebene, wenn Sie sie einschalten',
      earthsearch: 'Suche nach der neuesten wolkenfreien Sentinel-2-Aufnahme, wenn Sie die Vegetationsebene einschalten',
      planetary: 'Daten zur Bodenbedeckung (ESA WorldCover) und Landsat-Oberflächentemperatur, wenn Sie die Ebene Bodenbedeckung oder Oberflächentemperatur einschalten',
      weather: 'Historische Wetter- und Winddaten, das Wetter für die Ebene Thermischer Komfort und die zehnjährige Aufzeichnung von Regen, Luftfeuchte und Temperatur für den Bereich Regen und Luftfeuchte',
      photon: 'Ortssuche',
      nominatim: 'Ortssuche (Ersatz)',
      esri: 'Satellitenbilder, wenn Sie sie einschalten, und Dachfarben für die 3D-Gebäude, wenn Sie sie einschalten',
      eox: 'Satellitenbilder, wenn Sie sie wählen',
      rlp: 'Flurstücke in Rheinland-Pfalz',
      lux: 'Flurstücke in Luxemburg',
      proxy: 'Leitet Anfragen an Dienste weiter, die das erfordern',
      turnstile: 'Bot-Prüfung, bevor Flurstücksabfragen in Deutschland und Luxemburg über den Proxy laufen, nur wo die Website sie eingeschaltet hat',
    },
    storageIntro:
      '<p>GravityMap speichert Folgendes in Ihrem Browser, damit Ihre Arbeit beim nächsten Mal noch da ist und Kartendaten nicht erneut heruntergeladen werden müssen. Nichts davon wird an uns gesendet oder zum Tracking genutzt. Zwischenspeicher werden je Schlüsselpräfix abgelegt; „…“ steht für den Bereich oder die Kachel. Ihr Rückgängig-Verlauf liegt nur im Arbeitsspeicher, solange die Seite offen ist, und wird nie gespeichert.</p>',
    storageCols: ['Schlüssel', 'Ort', 'Inhalt und Zweck', 'Dauer'],
    storageWhere: { localStorage: 'Local Storage', indexedDB: 'IndexedDB' },
    storageItems: {
      welcome:
        'Merkt sich, dass Sie auf dem Willkommensbildschirm „Nicht mehr anzeigen“ gewählt haben, und welche „Neu“-Seite Sie zuletzt gesehen haben.',
      locale: 'Die gewählte Sprache.',
      theme: 'Das gewählte helle oder dunkle Design.',
      roofColors: 'Ob der Schalter „Gebäude mit ihrer Dachfarbe einfärben“ eingeschaltet ist.',
      mapTerrain: 'Ob das Geländerelief in der 3D-Grundkarte gezeigt wird und wie stark es überhöht ist.',
      tour: 'Merkt sich, dass Sie die Einführungstour beendet oder übersprungen haben, damit sie nicht erneut angeboten wird.',
      project:
        'Ihr aktuelles Projekt: Standortgrenze, Ebenen, Stil, Skizzennotizen und Einstellungen, damit es dort weitergeht, wo Sie aufgehört haben.',
      projectLegacy:
        'Ein von einer älteren Version gespeichertes Projekt. Wird einmal gelesen und ersetzt.',
      presets: 'Von Ihnen gespeicherte Stilvorlagen.',
      tiles:
        'Heruntergeladene Gebäude-, Straßen- und Geländekacheln, damit sie beim nächsten Mal schneller laden.',
      models: 'Die 3D-Modelle, die Sie auf dem Standort platziert haben (die Dateien und ihre Lage).',
      parcels: 'Heruntergeladene Flurstücke.',
      wind: 'Heruntergeladene Wetter- und Winddaten.',
      climate: 'Heruntergeladene stündliche Wetterdaten für die Ebene Thermischer Komfort, damit sie beim nächsten Mal schneller öffnet.',
      'climate-normals': 'Heruntergeladene Wetteraufzeichnung der letzten zehn Jahre (Regen, Luftfeuchte, Temperatur) für den Bereich Regen und Luftfeuchte und den Bericht, damit sie beim nächsten Mal schneller öffnet.',
    },
    untilCleared: 'Bis Sie es löschen',
    cacheRefresh: 'Nach {n} Tagen erneuert; bleibt, bis Sie es löschen',
    clearH: 'Meine Daten löschen',
    clearBody:
      '<p>Damit wird alles aus der Tabelle oben aus diesem Browser gelöscht. Exportieren Sie Ihr Projekt vorher, wenn Sie es behalten möchten.</p>',
    clearBtn: 'Meine Daten löschen',
    clearConfirm:
      'Projekt, Vorlagen, Einstellungen und Kartenzwischenspeicher aus diesem Browser löschen? Das kann nicht rückgängig gemacht werden.',
    clearDone: 'Fertig. Die GravityMap-Daten wurden aus diesem Browser gelöscht.',
    noScript:
      'Zum Löschen wird JavaScript benötigt. Sie können auch die Projekteinstellungen in GravityMap oder die Website-Daten-Einstellungen Ihres Browsers verwenden.',
    terms: [
      {
        h: 'Kostenlos und Open Source',
        body: '<p>GravityMap ist kostenlos und Open Source unter der <a href="{repo}/blob/main/LICENSE">GNU Affero General Public License v3.0</a> (AGPL-3.0). Der <a href="{repo}">Quellcode</a> ist öffentlich. Betreiber ist {op}. Ein Konto ist nicht nötig.</p><p>Die Lizenz gilt für den Code, nicht für die Marke. Der Name GravityMap, das Logo und die Adresse gravity-map.com sind für {op} vorbehalten; siehe die Datei <a href="{repo}/blob/main/NOTICE">NOTICE</a>. Zeichnungen, Modelle und Berichte, die Sie mit GravityMap erstellen, gehören Ihnen.</p>',
      },
      {
        h: 'Freiwillige Unterstützung',
        body: '<p>GravityMap verlinkt auf externe Seiten, auf denen Sie das Projekt mit einer Spende unterstützen können. Spenden sind freiwillig, kein Entgelt für eine Leistung und geben keine zusätzlichen Funktionen, Vorrang oder Rechte. Diese Seiten haben eigene Nutzungsbedingungen und Datenschutzerklärungen.</p>',
      },
      {
        h: 'Keine Gewährleistung',
        body: '<p>GravityMap wird „wie besehen“ und ohne jede Gewährleistung bereitgestellt. Es kann Fehler enthalten, und die externen Datendienste können ausfallen oder sich ändern.</p>',
      },
      {
        h: 'Keine Vermessungsdaten oder Fachberatung',
        body: '<p>Karten, Gebäude, Gelände, Sonne, Schatten, Wind und Flurstücke stammen aus offenen Quellen und Modellen. Sie sind keine vermessenen oder amtlichen Daten und können unvollständig oder veraltet sein. GravityMap ersetzt keine fachliche, rechtliche, vermessungstechnische oder ingenieurtechnische Beratung. Prüfen Sie alles, worauf Sie sich verlassen, etwa für Genehmigungen, Bau oder Verträge.</p>',
      },
      {
        h: 'Datenlizenzen',
        body: '<p>Die Kartendaten behalten ihre eigenen Lizenzen, zum Beispiel ODbL (OpenStreetMap, Overture Maps) und CC BY 4.0 (Open-Meteo, Sentinel-2-Bilder). Wenn Sie mit GravityMap erstellte Zeichnungen oder Modelle veröffentlichen, behalten Sie die von GravityMap hinzugefügten Quellenangaben bei. Die vollständige Liste steht unter Hilfe → Über und in <a href="{repo}/blob/main/docs/LICENSES.md">LICENSES.md</a>.</p>',
      },
      {
        h: 'Faire Nutzung',
        body: '<p>Beachten Sie die Nutzungsrichtlinien der Dienste, die GravityMap verwendet. Nutzen Sie GravityMap nicht für Massen-Downloads, Scraping oder automatisierte Massenanfragen.</p>',
      },
      {
        h: 'Haftungsbeschränkung',
        body: '<p>Soweit gesetzlich zulässig, haftet {op} nicht für Schäden aus der Nutzung von GravityMap oder seiner Daten. Die Haftung, die gesetzlich nicht beschränkt werden kann, etwa für Vorsatz oder grobe Fahrlässigkeit, bleibt unberührt.</p>',
      },
      {
        h: 'Anwendbares Recht',
        body: '<p>Es gilt das Recht des Haschemitischen Königreichs Jordanien. Als Verbraucher behalten Sie den Schutz der zwingenden Vorschriften des Landes, in dem Sie leben.</p>',
      },
      {
        h: 'Änderungen',
        body: '<p>Ändern sich diese Bedingungen, ändert sich das Datum oben, und die Änderung wird im <a href="{repo}/blob/main/CHANGELOG.md">Änderungsprotokoll</a> vermerkt. Fragen: {contact}. Siehe auch die <a href="{privacy}">Datenschutzerklärung</a>.</p>',
      },
    ],
  },

  ar: {
    name: 'العربية',
    dir: 'rtl',
    titles: { privacy: 'سياسة الخصوصية', storage: 'ما الذي نخزّنه', terms: 'شروط الاستخدام' },
    back: 'العودة إلى GravityMap',
    updated: 'آخر تحديث',
    contactMissing: '(سيُضاف بريد التواصل)',
    privacy: [
      {
        h: 'باختصار',
        body: '<ul><li>لا يضع GravityMap <strong>بنفسه أي ملفات تعريف ارتباط (كوكيز)</strong>، ولا يستخدم <strong>التحليلات أو التتبّع أو الإعلانات أو الحسابات</strong>. استثناء ضيّق من خدمة نستخدمها: حيث يفعّل الموقع فحص الروبوتات الاختياري لطلبات قطع الأراضي في ألمانيا ولوكسمبورغ، قد تحفظ Cloudflare ملف تعريف ارتباط أمنيًا (انظر «ما الذي يُعالَج»).</li><li>لا تُرسَل إلينا أي بيانات شخصية. تُحفظ مشاريعك وإعداداتك في متصفحك فقط.</li><li>لعرض الخرائط والبيانات، يتصل متصفحك بالخدمات الخارجية المذكورة أدناه. تتلقى هذه الخدمات عنوان IP الخاص بك وما تطلبه، مثل نص البحث أو منطقة موقعك.</li></ul>',
      },
      {
        h: 'الجهة المسؤولة',
        body: '<p>يُدار GravityMap من قِبل <strong>{op}</strong> ومقرّه الأردن، وهو الجهة المسؤولة (المتحكّم) بموجب اللائحة العامة لحماية البيانات في الاتحاد الأوروبي (GDPR). للتواصل: {contact}.</p>',
      },
      {
        h: 'ما الذي يُعالَج ولماذا وعلى أي أساس قانوني',
        body: '<ul><li><strong>البيانات المخزّنة على جهازك:</strong> مشروعك الحالي (ويشمل ملاحظات الرسم ونماذج 3D المُوضَعة) وأنماطك المحفوظة وإعداداتك ونسخ مؤقتة من بيانات الخرائط وسجلات الطقس التي نُزّلت. لا تغادر متصفحك أبدًا. القائمة الكاملة في صفحة <a href="{storage}">ما الذي نخزّنه</a>. تخزينها ضروري حتمًا للخدمة التي تطلبها، لذا لا حاجة إلى طلب موافقة (المادة 5(3) من توجيه الخصوصية الإلكترونية).</li><li><strong>عنوان IP وتفاصيل الطلب</strong> (الوقت والمتصفح والعنوان المطلوب): كل طلب على الويب يكشفها للخادم الذي يجيب عنه. الأساس القانوني: تقديم الخدمة التي طلبتها (المادة 6(1)(ب) من GDPR) ومصلحتنا المشروعة في تشغيل الموقع بموثوقية وأمان (المادة 6(1)(و)).</li><li><strong>نص البحث:</strong> عند البحث عن مكان يُرسَل النص إلى Photon وNominatim.</li><li><strong>موقع المشروع:</strong> طلبات بلاطات الخرائط والمباني والتضاريس والطقس والصور الجوية وقطع الأراضي تكشف المنطقة التي تدرسها.</li><li><strong>فحص الروبوتات (اختياري؛ قطع الأراضي في ألمانيا ولوكسمبورغ فقط):</strong> ينطبق هذا فقط حيث يفعّل الموقع الفحص. وعندها تمرّ هذه الطلبات عبر وسيطنا على Cloudflare، الذي يطلب أولًا من Cloudflare Turnstile التمييز بين البشر والروبوتات. وحيث يكون الفحص معطّلًا لا يحدث شيء من هذا ولا يُتصل بـ challenges.cloudflare.com. يعمل Turnstile في إطار من challenges.cloudflare.com ويتلقى عنوان IP وتفاصيل متصفحك، وقد يحفظ ملف تعريف ارتباط أو عنصرًا مشابهًا خاصًا به لأغراض الأمان فقط. تقرر Cloudflare كيفية ذلك، راجع سياسة الخصوصية لديها. لا يُحمَّل إلا عندما يحتاجه طلب من هذا النوع، ولا يُحمَّل أبدًا عند فتح التطبيق، وتبقى النتيجة في الذاكرة عشر دقائق. الأساس القانوني: مصلحتنا المشروعة في حماية الوسيط من إساءة الاستخدام (المادة 6(1)(و) من GDPR)؛ والتخزين ضروري حتمًا لهذه الوظيفة الأمنية (المادة 5(3) من توجيه الخصوصية الإلكترونية).</li></ul><p>قبل أن تقوم بأي إجراء، لا يُحمَّل إلا الموقع نفسه (Cloudflare) وبلاطات خريطة العرض الافتتاحي (OpenFreeMap). أما بقية الخدمات فلا يُتصل بها إلا عند البحث أو الرسم أو تحميل البيانات.</p>',
      },
      {
        h: 'من يتلقى البيانات',
        body: '{recipients}<p>تحدد كل خدمة مدة احتفاظها بسجلات خوادمها، راجع سياستها الخاصة.</p><p>روابط صفحات التبرع (قائمة «تبرّع» وشاشة الترحيب والمساعدة ← حول GravityMap) روابط عادية: لا يتصل متصفحك بتلك المواقع إلا إذا نقرت على أحدها.</p>',
      },
      {
        h: 'النقل خارج الاتحاد الأوروبي',
        body: '<p>بعض الخدمات مقرّها في الولايات المتحدة (مشار إليها أعلاه). تذكر هذه الشركات أنها تحمي عمليات النقل عبر إطار خصوصية البيانات بين الاتحاد الأوروبي والولايات المتحدة أو البنود التعاقدية القياسية للاتحاد الأوروبي، والتفاصيل في سياساتها. وتتمتع سويسرا، مقر Open-Meteo، بقرار كفاية من الاتحاد الأوروبي. لا تُرسَل أي بيانات شخصية إلى {op}.</p>',
      },
      {
        h: 'مدة الاحتفاظ بالبيانات',
        body: '<ul><li>على جهازك: حتى تحذفها بزر <strong>مسح بياناتي</strong> (في إعدادات المشروع أو في صفحة <a href="{storage}">ما الذي نخزّنه</a>) أو من إعدادات متصفحك. تُحدَّث النسخ المؤقتة للخرائط بعد 7 إلى 365 يومًا.</li><li>لدى الخدمات الخارجية: وفق سياساتها الخاصة.</li></ul>',
      },
      {
        h: 'حقوقك',
        body: '<p>بموجب GDPR لك الحق في الوصول إلى بياناتك وتصحيحها ومحوها وتقييد معالجتها ونقلها، والاعتراض على المعالجة القائمة على المصلحة المشروعة (المواد 15–21). ويمكنك أيضًا تقديم شكوى إلى سلطة رقابية لحماية البيانات، ولا سيما في دولة الاتحاد الأوروبي التي تعيش أو تعمل فيها.</p><p>بما أن {op} لا يحتفظ بأي بيانات عنك، يمكنك ممارسة معظم هذه الحقوق بنفسك: زر <strong>مسح بياناتي</strong> يمحو كل شيء على جهازك، وتصدير ملف المشروع يمنحك بياناتك بصيغة قابلة للنقل. بخصوص سجلات الخوادم، تواصل مع الخدمة المعنية، وسنساعدك إن راسلتنا على {contact}. وإن كنت في الأردن فلك أيضًا الحقوق الواردة في قانون حماية البيانات الشخصية (القانون رقم 24 لسنة 2023).</p>',
      },
      {
        h: 'لا قرارات آلية',
        body: '<p>لا توجد قرارات آلية ولا تنميط.</p>',
      },
      {
        h: 'التغييرات',
        body: '<p>إذا تغيّرت هذه السياسة يتغيّر التاريخ في أعلى الصفحة ويُذكر التغيير في <a href="{repo}/blob/main/CHANGELOG.md">سجل التغييرات</a>. وأي ميزة تتطلب موافقتك، مثل التحليلات، لن تعمل قبل أن توافق عليها صراحةً.</p>',
      },
    ],
    recipientCols: ['الخدمة', 'الغرض', 'الخوادم التي يُتصل بها', 'المقر'],
    regions: { EU: 'الاتحاد الأوروبي', CH: 'سويسرا', US: 'الولايات المتحدة' },
    onOpen: 'يُتصل بها عند فتح التطبيق',
    purposes: {
      hosting: 'استضافة الموقع',
      basemap: 'بلاطات الخريطة الأساسية',
      aws: 'المباني والطرق واستعمالات الأراضي (Overture Maps)، وارتفاعات التضاريس، وبيانات القمر الصناعي Sentinel-2 لطبقة الغطاء النباتي إذا فعّلتها',
      earthsearch: 'البحث عن أحدث صورة صافية من Sentinel-2، إذا فعّلت طبقة الغطاء النباتي',
      planetary: 'بيانات الغطاء الأرضي (ESA WorldCover) وحرارة السطح من Landsat، إذا فعّلت طبقة الغطاء الأرضي أو حرارة السطح',
      weather: 'بيانات الطقس والرياح التاريخية، والطقس لطبقة الراحة الحرارية، وسجل الأمطار والرطوبة ودرجة الحرارة لعشر سنوات للوحة الأمطار والرطوبة',
      photon: 'البحث عن الأماكن',
      nominatim: 'البحث عن الأماكن (بديل)',
      esri: 'صور الأقمار الصناعية، إذا فعّلتها، وألوان الأسطح للمباني ثلاثية الأبعاد، إذا فعّلتها',
      eox: 'صور الأقمار الصناعية، إذا اخترتها',
      rlp: 'قطع الأراضي في راينلاند بفالتس (ألمانيا)',
      lux: 'قطع الأراضي في لوكسمبورغ',
      proxy: 'تمرير الطلبات إلى الخدمات التي تحتاج ذلك',
      turnstile: 'فحص ضد الروبوتات قبل أن تمرّ طلبات قطع الأراضي في ألمانيا ولوكسمبورغ عبر الوسيط، فقط حيث يفعّله الموقع',
    },
    storageIntro:
      '<p>يحفظ GravityMap ما يلي في متصفحك لكي يبقى عملك موجودًا في المرة القادمة ولا يلزم تنزيل بيانات الخرائط من جديد. لا يُرسَل شيء من ذلك إلينا ولا يُستخدم للتتبّع. تُحفظ النسخ المؤقتة لكل بادئة مفتاح على حدة، وتشير «…» إلى المنطقة أو البلاطة. سجل التراجع يبقى في الذاكرة فقط ما دامت الصفحة مفتوحة ولا يُحفظ أبدًا.</p>',
    storageCols: ['المفتاح', 'المكان', 'المحتوى والغرض', 'المدة'],
    storageWhere: { localStorage: 'التخزين المحلي', indexedDB: 'IndexedDB' },
    storageItems: {
      welcome: 'يتذكر أنك اخترت «لا تعرض هذا مرة أخرى» في شاشة الترحيب، وآخر صفحة «الجديد» شاهدتها.',
      locale: 'اللغة التي اخترتها.',
      theme: 'المظهر الفاتح أو الداكن الذي اخترته.',
      roofColors: 'هل مفتاح «تلوين المباني بلون أسطحها» مفعّل.',
      mapTerrain: 'هل تُعرض تضاريس الأرض في الخريطة الأساسية ثلاثية الأبعاد، وبأي تضخيم.',
      tour: 'يتذكر أنك أنهيت جولة التعريف أو تخطيتها، كي لا تُعرض عليك مجددًا.',
      project: 'مشروعك الحالي: حدود الموقع والطبقات والنمط وملاحظات الرسم والإعدادات، ليُفتح من حيث توقفت.',
      projectLegacy: 'مشروع حفظه إصدار أقدم. يُقرأ مرة واحدة ثم يُستبدل.',
      presets: 'الأنماط التي حفظتها.',
      tiles: 'بلاطات المباني والطرق والتضاريس التي نُزّلت، لتُحمَّل أسرع في المرة القادمة.',
      models: 'نماذج ثلاثية الأبعاد التي وضعتها على الموقع (الملفات ومواضعها).',
      parcels: 'قطع الأراضي التي نُزّلت.',
      wind: 'بيانات الطقس والرياح التي نُزّلت.',
      climate: 'بيانات الطقس الساعية التي نُزّلت لطبقة الراحة الحرارية، لتُفتح أسرع في المرة القادمة.',
      'climate-normals': 'سجل الطقس لعشر سنوات (المطر والرطوبة والحرارة) الذي نُزّل للوحة الأمطار والرطوبة وللتقرير، ليُفتح أسرع في المرة القادمة.',
    },
    untilCleared: 'حتى تحذفه',
    cacheRefresh: 'يُحدَّث بعد {n} يومًا، ويبقى حتى تحذفه',
    clearH: 'مسح بياناتي',
    clearBody:
      '<p>يحذف هذا كل ما في الجدول أعلاه من هذا المتصفح. صدّر مشروعك أولًا إن أردت الاحتفاظ به.</p>',
    clearBtn: 'مسح بياناتي',
    clearConfirm:
      'حذف مشروعك وأنماطك وإعداداتك والنسخ المؤقتة للخرائط من هذا المتصفح؟ لا يمكن التراجع عن ذلك.',
    clearDone: 'تم. حُذفت بيانات GravityMap من هذا المتصفح.',
    noScript:
      'يتطلب المسح تفعيل JavaScript. يمكنك أيضًا استخدام إعدادات المشروع في GravityMap أو إعدادات بيانات المواقع في متصفحك.',
    terms: [
      {
        h: 'مجاني ومفتوح المصدر',
        body: '<p>GravityMap مجاني ومفتوح المصدر بموجب <a href="{repo}/blob/main/LICENSE">رخصة GNU Affero العامة الإصدار 3.0</a> (AGPL-3.0). و<a href="{repo}">الشيفرة المصدرية</a> متاحة للعموم. ويديره {op}. لا تحتاج إلى حساب.</p><p>تشمل الرخصة الشيفرة وليس العلامة. فاسم GravityMap وشعاره وعنوان gravity-map.com محفوظة لـ{op}؛ راجع ملف <a href="{repo}/blob/main/NOTICE">NOTICE</a>. أما الرسومات والنماذج والتقارير التي تنشئها بـGravityMap فهي ملك لك.</p>',
      },
      {
        h: 'الدعم الطوعي',
        body: '<p>يضع GravityMap روابط إلى صفحات خارجية يمكنك من خلالها دعمه بتبرع. التبرعات طوعية، وليست مقابل خدمة، ولا تمنح ميزات إضافية أو أولوية أو حقوقًا. لهذه المواقع شروطها وسياسات خصوصيتها الخاصة.</p>',
      },
      {
        h: 'بلا ضمان',
        body: '<p>يُقدَّم GravityMap «كما هو» دون أي ضمان. قد يحتوي على أخطاء، وقد تتوقف خدمات البيانات الخارجية أو تتغير.</p>',
      },
      {
        h: 'ليست بيانات مساحية ولا استشارة مهنية',
        body: '<p>الخرائط والمباني والتضاريس والشمس والظلال والرياح وقطع الأراضي مصدرها بيانات ونماذج مفتوحة، وليست بيانات مساحية أو رسمية، وقد تكون ناقصة أو قديمة. لا يغني GravityMap عن الاستشارة المهنية أو القانونية أو المساحية أو الهندسية. تحقّق من كل ما تعتمد عليه، مثل التراخيص أو البناء أو العقود.</p>',
      },
      {
        h: 'تراخيص البيانات',
        body: '<p>تحتفظ بيانات الخرائط بتراخيصها الخاصة، مثل ODbL (OpenStreetMap وOverture Maps) وCC BY 4.0 (Open-Meteo وصور Sentinel-2). عند نشر رسومات أو نماذج أعددتها بـGravityMap، أبقِ على الإسناد الذي يضيفه GravityMap. القائمة الكاملة في المساعدة ← حول وفي <a href="{repo}/blob/main/docs/LICENSES.md">LICENSES.md</a>.</p>',
      },
      {
        h: 'الاستخدام العادل',
        body: '<p>التزم بسياسات الاستخدام للخدمات التي يعتمد عليها GravityMap. لا تستخدم GravityMap للتنزيل الجماعي أو الكشط أو الطلبات الآلية الكثيفة.</p>',
      },
      {
        h: 'حدود المسؤولية',
        body: '<p>في الحدود التي يسمح بها القانون، لا يتحمل {op} المسؤولية عن أي ضرر ينشأ عن استخدام GravityMap أو بياناته. ولا يحدّ ذلك من المسؤولية التي لا يجوز تحديدها قانونًا، كحالات القصد أو الإهمال الجسيم.</p>',
      },
      {
        h: 'القانون الواجب التطبيق',
        body: '<p>تخضع هذه الشروط لقوانين المملكة الأردنية الهاشمية. وإن كنت مستهلكًا، فلا ينتقص ذلك من الحماية التي تمنحك إياها القوانين الإلزامية في البلد الذي تعيش فيه.</p>',
      },
      {
        h: 'التغييرات',
        body: '<p>إذا تغيّرت هذه الشروط يتغيّر التاريخ في أعلى الصفحة ويُذكر التغيير في <a href="{repo}/blob/main/CHANGELOG.md">سجل التغييرات</a>. للأسئلة: {contact}. راجع أيضًا <a href="{privacy}">سياسة الخصوصية</a>.</p>',
      },
    ],
  },
};
