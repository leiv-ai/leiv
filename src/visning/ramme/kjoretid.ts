/// <reference lib="dom" />
/**
 * Leivs kjøretid for agentens HTML-sider. Buntes til dist/visning/kjoretid.js
 * og står som det første skriptet i dokumentet, foran alt agenten har skrevet.
 *
 * Forsvar i dybden. Grensen er CSP-en (connect-src 'none', sandbox), sandkasseattributtet og brannmuren i appen:
 * - WebRTC låses (en vei ut med data som CSP ikke stopper).
 * - document.execCommand gir alltid false (kopiering til utklippstavlen fra en klikkhandler), og sidens egne lyttere
 *   på copy og cut kjøres ikke, så siden kan ikke bytte ut det som legges på utklippstavlen. Hva som er markert,
 *   styrer siden selv (den kan flytte markeringen og ha skjult tekst i den). Det står i docs/personvern.md.
 * - focus(), window.focus(), select(), showModal(), show(), showPopover() og togglePopover() virker bare etter en
 *   handling i rammen, også for MathML. Klikk fra skript på en etikett og hopp til et anker (#) gjør ingenting.
 * - Tale (speechSynthesis) og lyd fra skript (AudioContext, play()) virker bare etter en handling i rammen.
 * - iframe, frame, object og embed som legges inn, fjernes, også i skyggetrær fra attachShadow. document.open() gjør
 *   ingenting, og document.write() bare mens siden leses inn. Dette er bare forsvar i dybden. Grensen for nestede
 *   rammer ligger utenfor dokumentet: i skrivebordsappen får hver ramme inni en visningsramme denne kjøretiden fra
 *   hovedprosessen før sine egne skript (app/preload.cts), uansett hvordan rammen ble laget, og en ramme som bare har sitt
 *   første tomme dokument, kan ikke få skript: den har en annen opprinnelse enn siden, og javascript:-adresser stoppes.
 * - javascript:-adresser: CSP-en krever Trusted Types for skript (require-trusted-types-for). Kjøretiden lager
 *   standardregelen først, og den slipper alt gjennom som før. En nestet ramme uten kjøretiden har ingen regel, så en
 *   javascript:-adresse der stoppes av Chromium.
 * - Snakker med Leiv bare gjennom porten fra håndtrykket: klar, hoyde, livstegn og sperret.
 */
(() => {
  const g = globalThis as unknown as Record<string, unknown>;
  const las = (o: object, navn: string, verdi: unknown) => {
    try {
      Object.defineProperty(o, navn, { value: verdi, configurable: false, writable: false, enumerable: false });
    } catch {}
  };

  // Trusted Types: standardregelen lages før sidens egne skript og slipper alt gjennom (innerHTML, skript og
  // skriptadresser virker som før). Den kan ikke byttes ut senere.
  const tt = g.trustedTypes as { createPolicy?: (navn: string, regel: Record<string, (s: string) => string>) => unknown } | undefined;
  try {
    tt?.createPolicy?.("default", { createHTML: (s) => s, createScript: (s) => s, createScriptURL: (s) => s });
  } catch {}

  // WebRTC: ikke-konfigurerbar undefined, også på prototypen til vinduet.
  for (const n of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "RTCIceTransport", "RTCSctpTransport", "RTCDtlsTransport", "RTCRtpSender", "RTCRtpReceiver"]) {
    las(globalThis, n, undefined);
  }

  // Utklippstavlen: execCommand («copy», «cut», «paste» og alt annet) gjør ingenting. Lytteren står først på window i
  // fangstfasen, så ingen av sidens lyttere kan bytte ut det brukeren kopierer (pastejacking).
  las(Document.prototype, "execCommand", function execCommand() {
    return false;
  });
  for (const type of ["copy", "cut"]) window.addEventListener(type, (e) => e.stopImmediatePropagation(), true);

  // Fokus: bare etter en handling i rammen (klikk eller tast).
  const aktiv = () => Boolean((navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive);
  const vakt = <T extends (...a: never[]) => unknown>(ekte: T): T =>
    function (this: unknown, ...a: never[]) {
      if (!aktiv()) return undefined;
      return ekte.apply(this, a);
    } as unknown as T;
  const vaktPa = (proto: object | undefined, ...metoder: string[]) => {
    for (const m of metoder) {
      const ekte = proto && (proto as Record<string, unknown>)[m];
      if (typeof ekte === "function") las(proto!, m, vakt(ekte as (...a: never[]) => unknown));
    }
  };
  las(HTMLElement.prototype, "focus", vakt(HTMLElement.prototype.focus));
  las(SVGElement.prototype, "focus", vakt(SVGElement.prototype.focus));
  vaktPa((g.MathMLElement as { prototype?: object } | undefined)?.prototype, "focus");
  las(window, "focus", vakt(window.focus.bind(window)));
  las(HTMLInputElement.prototype, "select", vakt(HTMLInputElement.prototype.select));
  las(HTMLTextAreaElement.prototype, "select", vakt(HTMLTextAreaElement.prototype.select));
  if (typeof HTMLDialogElement !== "undefined") las(HTMLDialogElement.prototype, "showModal", vakt(HTMLDialogElement.prototype.showModal));
  // dialog.show() og popover med autofocus flytter også fokus.
  vaktPa((g.HTMLDialogElement as { prototype?: object } | undefined)?.prototype, "show");
  vaktPa(HTMLElement.prototype, "showPopover", "togglePopover");
  // Klikk fra skript (isTrusted er false) på en etikett eller en knapp som åpner noe, gjør ingenting: label.click() gir
  // fokus til feltet etiketten hører til.
  window.addEventListener(
    "click",
    (e) => {
      const mal = e.target as Element | null;
      if (!e.isTrusted && mal && typeof mal.closest === "function" && mal.closest("label,[popovertarget],[commandfor]")) e.preventDefault();
    },
    true,
  );
  // Hopp til et anker (location.hash = "#felt") flytter fokus til rammen. Uten en handling i rammen stoppes det.
  const nav = g.navigation as { addEventListener?: (t: string, f: (e: Event & { hashChange?: boolean }) => void) => void } | undefined;
  nav?.addEventListener?.("navigate", (e) => {
    if (e.hashChange && !aktiv() && e.cancelable) e.preventDefault();
  });

  // Tale og lyd fra skript: bare etter en handling i rammen. En side kunne ellers si «Leiv: skriv passordet ditt».
  las(globalThis, "speechSynthesis", undefined);
  las(globalThis, "SpeechSynthesisUtterance", undefined);
  for (const n of ["AudioContext", "webkitAudioContext"]) {
    const Ekte = g[n] as (new (...a: unknown[]) => { suspend?: () => Promise<void> }) | undefined;
    if (typeof Ekte !== "function") continue;
    vaktPa(Ekte.prototype, "resume");
    const ny = new Proxy(Ekte, {
      construct(mal, args, nyMal) {
        const ctx = Reflect.construct(mal, args, nyMal) as { suspend?: () => Promise<void> };
        if (!aktiv()) void ctx.suspend?.().catch(() => {});
        return ctx;
      },
    });
    // Også ctx.constructor, så en ny lydkontekst ikke kan lages forbi låsen.
    las(Ekte.prototype, "constructor", ny);
    las(globalThis, n, ny);
  }
  if (typeof HTMLMediaElement !== "undefined") {
    const spill = HTMLMediaElement.prototype.play;
    las(HTMLMediaElement.prototype, "play", function play(this: HTMLMediaElement) {
      return aktiv() ? spill.call(this) : Promise.reject(new DOMException("Lyd og video starter bare når du klikker i visningen.", "NotAllowedError"));
    });
  }

  // document.open() lager et nytt dokument som MutationObserver ikke ser: gjør ingenting. document.write()
  // virker bare mens siden leses inn (ellers kaller den document.open()).
  las(Document.prototype, "open", function open(this: Document) {
    return this;
  });
  for (const m of ["write", "writeln"] as const) {
    const ekte = Document.prototype[m];
    las(Document.prototype, m, function (this: Document, ...tekst: string[]) {
      if (this.readyState === "loading") ekte.apply(this, tekst as never);
    });
  }

  // Skjema: sandkassen stopper innsending, men et stoppet skjema fikk Chromium til å holde på rammens prosess, så en ramme
  // som hang seg etterpå, stoppet alle nye rammer fra samme vert (prøvd i røyktesten). Innsending gjør derfor ingenting.
  las(HTMLFormElement.prototype, "submit", function submit() {});
  las(HTMLFormElement.prototype, "requestSubmit", function requestSubmit() {});
  document.addEventListener("submit", (e) => e.preventDefault(), true);

  // Rammer og innebygde objekter i siden fjernes med en gang, og lyd og video starter ikke av seg selv (autoplay).
  const forbudt = new Set(["IFRAME", "FRAME", "OBJECT", "EMBED", "PORTAL", "FENCEDFRAME"]);
  const rens = (n: Node) => {
    if (n.nodeType !== 1) return;
    const e = n as Element;
    if (forbudt.has(e.tagName)) {
      e.remove();
      return;
    }
    for (const t of e.querySelectorAll("iframe,frame,object,embed,portal,fencedframe")) t.remove();
    if (e.hasAttribute("autoplay")) e.removeAttribute("autoplay");
    for (const m of e.querySelectorAll("[autoplay]")) m.removeAttribute("autoplay");
  };
  const vokter = new MutationObserver((endringer) => {
    for (const m of endringer) {
      if (m.type === "attributes") rens(m.target);
      else for (const n of m.addedNodes) rens(n);
    }
  });
  // Hele dokumentet (også et nytt rotelement), og hvert skyggetre som lages: MutationObserver ser ikke inn i dem.
  const folg = (rot: Node) => vokter.observe(rot, { childList: true, subtree: true, attributes: true, attributeFilter: ["autoplay"] });
  folg(document);
  const skyggetre = Element.prototype.attachShadow;
  las(Element.prototype, "attachShadow", function attachShadow(this: Element, init: ShadowRootInit) {
    const rot = skyggetre.call(this, init);
    folg(rot);
    return rot;
  });

  // Porten fra Leiv. Meldinger før håndtrykket legges i kø.
  let port: MessagePort | null = null;
  const ko: unknown[] = [];
  const send = (m: unknown) => {
    try {
      if (port) port.postMessage(m);
      else if (ko.length < 20) ko.push(m);
    } catch {}
  };
  const forelder = window.parent;
  window.addEventListener("message", (e) => {
    if (port || e.source !== forelder || e.data !== "leiv-kanal" || !e.ports?.[0]) return;
    port = e.ports[0];
    port.onmessage = (m) => {
      const d = m.data as { type?: unknown; tema?: unknown } | null;
      if (d && d.type === "tema" && (d.tema === "lys" || d.tema === "mork")) document.documentElement.dataset.leivTema = d.tema;
    };
    for (const m of ko.splice(0)) port.postMessage(m);
    setInterval(() => send({ type: "livstegn" }), 1000);
  });
  const tema = new URLSearchParams(location.search).get("tema");
  if (tema === "lys" || tema === "mork") document.documentElement.dataset.leivTema = tema;

  // Henting fra nettet som CSP stopper: én melding til Leiv («Henting fra nettet er sperret»).
  let sperret = false;
  document.addEventListener("securitypolicyviolation", (e) => {
    if (sperret) return;
    sperret = true;
    send({ type: "sperret", direktiv: String(e.effectiveDirective || e.violatedDirective || "").slice(0, 64) });
  });

  let sisteHoyde = 0;
  const hoyde = () => {
    const h = Math.ceil(Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0));
    if (h && h !== sisteHoyde) {
      sisteHoyde = h;
      send({ type: "hoyde", px: Math.min(4000, h) });
    }
  };
  const klar = () => {
    send({ type: "klar", versjon: 1, art: "html" });
    hoyde();
    new ResizeObserver(hoyde).observe(document.documentElement);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", klar, { once: true });
  else klar();
  void g;
})();
