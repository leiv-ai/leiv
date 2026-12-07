/**
 * Leiv-serveren lytter på 127.0.0.1 (src/server.ts). Navnet «localhost» kan også bety ::1, og mange programmer prøver
 * ::1 først. Leiv holder derfor den samme porten på ::1, så ikke et annet program kan lytte der og svare i Leivs navn.
 * Forespørsler som kommer dit, går til den samme serveren og gjennom de samme kontrollene.
 */
import http from "node:http";

/** Feilene som betyr at maskinen ikke har adressen (ingen IPv6). Da kan heller ingen andre lytte der. */
const INGEN_ADRESSE = new Set(["EADDRNOTAVAIL", "EAFNOSUPPORT"]);

/**
 * Lytter på `vert` (::1) og `port` for serveren `hoved`. Gir den nye serveren, eller null når maskinen ikke har adressen
 * (INGEN_ADRESSE). Bruker et annet program porten på `vert`, avvises den med koden EADDRINUSE, slik at oppstarten
 * prøver neste port eller stopper. Det gjelder også EACCES, som Windows gir når en annen konto holder porten med enerett.
 * Andre feil avvises som de er: da fortsetter ikke Leiv uten ::1.
 */
export function holdIpv6(hoved: http.Server, port: number, vert = "::1"): Promise<http.Server | null> {
  const ekstra = http.createServer((req, res) => void hoved.emit("request", req, res));
  return new Promise((resolve, reject) => {
    ekstra.once("error", (e: NodeJS.ErrnoException) => {
      if (INGEN_ADRESSE.has(e.code ?? "")) resolve(null);
      else if (e.code === "EADDRINUSE" || e.code === "EACCES") reject(Object.assign(new Error(`Port ${port} på ${vert} brukes av et annet program.`), { code: "EADDRINUSE" }));
      else reject(e);
    });
    ekstra.listen(port, vert, () => resolve(ekstra));
  });
}
