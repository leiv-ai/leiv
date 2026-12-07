import fs from "node:fs";
import path from "node:path";

export const codexBegrenserLesing = (plattform: NodeJS.Platform = process.platform): boolean => plattform === "darwin" || plattform === "linux";
export const CODEX_MANGLER_LESEGRENSE =
  "Leiv kan ikke begrense Codex til arbeidsmappen på denne maskinen. Velg en annen modell for å fortsette.";

export const INGEN_KOMMANDOSANDKASSE =
  "Leiv kan ikke kjøre kommandoer med beskyttet arbeidsmappe på denne maskinen. Bruk filverktøyene i Leiv i stedet.";

// Kjernen håndhever standardavslaget også for programmer som skallet starter. Arbeidsmappen gis som parameter.
// Programmer kan kjøres fra Apples mapper, Homebrew (/opt/homebrew på Apple-brikke, /usr/local på Intel) og Python fra
// python.org (/Library/Frameworks/Python.framework, med lenker i /usr/local/bin). Disse mappene kan leses, men ikke
// endres. Bare arbeidsmappen kan endres. Hjemmemappen er ikke med, så pakker installert med «pip install --user» i
// ~/Library/Python er ikke tilgjengelige. Python starter likevel, for site.py hopper over en mappe den ikke kan lese.
// Mappene over programmappene kan bare slås opp (metadata), ikke listes. Det trengs når et program finner sin egen sti
// med realpath, slik Python fra python.org gjør.
export const MAC_PROFIL = `
(version 1)
(deny default file-link)
(import "dyld-support.sb")
(allow process-info* (target self))
(allow process-fork sysctl-read)
(allow signal (target self))
(allow file-read-metadata (literal "/") (literal "/dev"))
(allow file-read-metadata (literal "/usr") (literal "/usr/local") (literal "/opt") (literal "/opt/homebrew")
                          (literal "/Library") (literal "/Library/Frameworks") (literal "/Library/Developer"))
(allow process-exec file-map-executable file-read* (subpath "/bin") (subpath "/usr/bin") (subpath "/usr/lib") (subpath "/usr/share")
                  (subpath "/System/Library") (subpath "/Library/Developer/CommandLineTools")
                  (subpath "/opt/homebrew/bin") (subpath "/opt/homebrew/opt") (subpath "/opt/homebrew/Cellar")
                  (subpath "/usr/local/bin") (subpath "/usr/local/opt") (subpath "/usr/local/Cellar") (subpath "/usr/local/lib")
                  (subpath "/Library/Frameworks/Python.framework")
                  (subpath (param "ARBEID")))
(allow file-read* (literal "/dev/null") (literal "/dev/urandom") (literal "/dev/random") (literal "/private/var/select/sh"))
(allow file-write* (subpath (param "ARBEID")))
(allow file-write-data (literal "/dev/null"))
`;

/** Kontroller navn og filtype uten å lese dokumentene. En uoversiktlig mappe får bare bruke de vanlige filverktøyene. */
export async function sjekkKommandofiler(arbeidsmappe: string, sperret: (sti: string) => string | null, signal: AbortSignal): Promise<void> {
  const rot = await fs.promises.realpath(arbeidsmappe);
  const mapper = [rot];
  let antall = 0;
  while (mapper.length) {
    signal.throwIfAborted();
    const mappe = mapper.pop()!;
    if (await fs.promises.realpath(mappe) !== mappe) throw new Error("Arbeidsmappen er endret. Velg mappen på nytt.");
    const katalog = await fs.promises.opendir(mappe);
    for await (const fil of katalog) {
      signal.throwIfAborted();
      if (++antall > 50_000) throw new Error("Velg en mindre prosjektmappe slik at Leiv kan kontrollere filene før det starter kommandoer.");
      const sti = path.join(mappe, fil.name);
      if (sperret(sti)) throw new Error("Prosjektmappen inneholder en fil eller mappe som Leiv beskytter. Velg en egen mappe med bare filene du skal jobbe med.");
      if (fil.isDirectory()) mapper.push(sti);
      else if (fil.isFile() && (await fs.promises.lstat(sti)).nlink > 1) {
        throw new Error("En fil i prosjektmappen har flere navn på disken. Velg en mappe med vanlige filkopier før du starter kommandoer.");
      }
    }
  }
}

/** Bare systemets faste programstier. Kommandotekst og arbeidsmappe er egne argumenter. */
export function isolertSkall(kommando: string, arbeidsmappe: string, plattform: NodeJS.Platform = process.platform, agentmapper: readonly string[] = []) {
  if (plattform === "darwin" && fs.existsSync("/usr/bin/sandbox-exec")) {
    const parametre = agentmapper.flatMap((mappe, i) => ["-D", `PROFIL${i}=${mappe}`]);
    const sperrer = agentmapper.map((_, i) => `(deny file-read* file-write* (subpath (param "PROFIL${i}")))`).join("\n");
    return { fil: "/usr/bin/sandbox-exec", argumenter: ["-D", `ARBEID=${arbeidsmappe}`, ...parametre, "-p", MAC_PROFIL + sperrer, "/bin/sh", "-c", kommando] };
  }
  throw new Error(INGEN_KOMMANDOSANDKASSE);
}
