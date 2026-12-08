/**
 * Felles for testene av agentmodulen (test/agenter-*.test.ts): et eget testhjem, falske «claude» og «codex» først i
 * PATH, en tar-bygger og en lokal nedlastingsserver som ligner downloads.claude.ai og releases.openai.com.
 *
 * Importerer ingenting fra src/: miljøet (LEIV_HJEM, PATH) må være satt før src/stier.ts leses.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const HER = path.dirname(fileURLToPath(import.meta.url));

export interface Testhjem {
  rot: string;
  /** LEIV_HJEM */
  hjem: string;
  /** Mappen med de falske programmene, først i PATH. */
  bin: string;
  tilstand: string;
  logg: string;
  arbeid: string;
}

/**
 * Lager et testhjem og setter miljøet: LEIV_HJEM, LEIV_INGEN_SKALLMILJO=1, falske agenter først i PATH (valgfritt), og
 * fjerner nøkler og tokener fra miljøet (felles regler for testene).
 */
export function lagTesthjem(navn: string, valg: { agenter?: ("claude" | "codex")[]; beholdPath?: boolean } = {}): Testhjem {
  const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `leiv-${navn}-`)));
  const hjem = path.join(rot, ".leiv");
  const bin = path.join(rot, "bin");
  const arbeid = path.join(rot, "arbeid");
  for (const m of [hjem, bin, arbeid]) fs.mkdirSync(m, { recursive: true });
  const tilstand = path.join(rot, "tilstand.json");
  const logg = path.join(rot, "kall.jsonl");
  fs.writeFileSync(tilstand, "{}");
  // Testhjemmet slettes når testprosessen avslutter (hver testfil kjører i sin egen prosess).
  process.on("exit", () => fs.rmSync(rot, { recursive: true, force: true }));
  for (const n of ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY", "CODEX_API_KEY", "LEIV_CLAUDE_UTGIVELSER", "LEIV_CODEX_KANAL", "LEIV_GIT_UTGIVELSER", "LEIV_SKRIVEBORD"]) {
    delete process.env[n];
  }
  process.env.LEIV_HJEM = hjem;
  process.env.LEIV_INGEN_SKALLMILJO = "1";
  // Agentene prøves som i et privat testbygg (LEIV_ABONNEMENT=paa, src/bygginnstillinger.ts). Standarden er av.
  process.env.LEIV_ABONNEMENT = "paa";
  process.env.OLLAMA_HOST = "127.0.0.1:9";
  process.env.FALSK_TILSTAND = tilstand;
  process.env.FALSK_LOGG = logg;
  for (const a of valg.agenter ?? []) lagFalskAgent(bin, a);
  // Bare de falske programmene og systemets egne mapper (ikke /opt/node22/bin, der en ekte claude ligger).
  const system = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"];
  process.env.PATH = valg.beholdPath ? `${bin}${path.delimiter}${process.env.PATH ?? ""}` : [bin, ...system].join(path.delimiter);
  process.env.HOME = path.join(rot, "brukerhjem");
  // På Windows leser os.homedir() USERPROFILE, ikke HOME.
  process.env.USERPROFILE = process.env.HOME;
  fs.mkdirSync(process.env.HOME, { recursive: true });
  return { rot, hjem, bin, tilstand, logg, arbeid };
}

/**
 * Om en ekte claude eller codex ligger i en av de kjente mappene utenfor testhjemmet (/usr/local/bin, /opt/homebrew/bin).
 * Testene som krever «ikke installert», hopper da over, så de aldri starter et ekte program.
 */
export function ekteAgentIKjenteMapper(): boolean {
  return ["/usr/local/bin", "/opt/homebrew/bin"].some((m) => ["claude", "codex"].some((n) => fs.existsSync(path.join(m, n))));
}

/** Skriver en kjørbar «claude» eller «codex» i `mappe` som starter den falske agenten med Node. */
export function lagFalskAgent(mappe: string, agent: "claude" | "codex", navn: string = agent): string {
  const fil = path.join(mappe, navn);
  const skript = path.join(HER, agent === "claude" ? "falsk-claude.mjs" : "falsk-codex.mjs");
  fs.writeFileSync(fil, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(skript)} "$@"\n`, { mode: 0o755 });
  return fil;
}

export function settTilstand(h: Testhjem, t: Record<string, unknown>): void {
  fs.writeFileSync(h.tilstand, JSON.stringify(t));
}

export function lesTilstand(h: Testhjem): Record<string, any> {
  return JSON.parse(fs.readFileSync(h.tilstand, "utf8"));
}

export function lesLogg(h: Testhjem): any[] {
  if (!fs.existsSync(h.logg)) return [];
  return fs.readFileSync(h.logg, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

export function tomLogg(h: Testhjem): void {
  fs.rmSync(h.logg, { force: true });
}

/* ---------- Tar ---------- */

export interface Taroppforing {
  navn: string;
  innhold?: string | Buffer;
  /** «0» fil (standard), «5» mappe, «2» symbolsk lenke, «1» hard lenke. */
  type?: "0" | "5" | "2" | "1" | "3";
  lenke?: string;
  modus?: number;
}

function hode(o: Taroppforing, storrelse: number): Buffer {
  const h = Buffer.alloc(512);
  const skrivTekst = (t: string, fra: number, lengde: number) => h.write(t.slice(0, lengde), fra, lengde, "utf8");
  const skrivTall = (n: number, fra: number, lengde: number) => skrivTekst(n.toString(8).padStart(lengde - 1, "0") + "\0", fra, lengde);
  skrivTekst(o.navn, 0, 100);
  skrivTall(o.modus ?? (o.type === "5" ? 0o755 : 0o644), 100, 8);
  skrivTall(0, 108, 8);
  skrivTall(0, 116, 8);
  skrivTall(storrelse, 124, 12);
  skrivTall(1_700_000_000, 136, 12);
  h.fill(0x20, 148, 156);
  h.write(o.type ?? "0", 156, 1, "ascii");
  if (o.lenke) skrivTekst(o.lenke, 157, 100);
  h.write("ustar\0", 257, 6, "ascii");
  h.write("00", 263, 2, "ascii");
  let sum = 0;
  for (const b of h) sum += b;
  skrivTekst(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8);
  return h;
}

/** Bygger et ukomprimert tar-arkiv. */
export function lagTar(oppforinger: Taroppforing[]): Buffer {
  const deler: Buffer[] = [];
  for (const o of oppforinger) {
    const innhold = o.type && o.type !== "0" ? Buffer.alloc(0) : Buffer.from(o.innhold ?? "");
    deler.push(hode(o, innhold.length), innhold, Buffer.alloc((512 - (innhold.length % 512)) % 512));
  }
  deler.push(Buffer.alloc(1024));
  return Buffer.concat(deler);
}

export const sha256 = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex");

/* ---------- Nedlastingsserveren ---------- */

/**
 * Et falskt program som svarer på --version, `auth status --json` og `login status` (innlogget), og skriver HOME til
 * en logg (for testen i tomt HOME).
 */
export function falskBinaer(utskrift: string): string {
  return [
    "#!/bin/sh",
    `if [ -n "$FALSK_BINLOGG" ]; then printf '%s\\n' "$HOME|$CLAUDE_CONFIG_DIR|$CODEX_HOME|$DISABLE_AUTOUPDATER" >> "$FALSK_BINLOGG"; fi`,
    `if [ "$1" = "--version" ]; then echo "${utskrift}"; exit 0; fi`,
    `if [ "$1" = "auth" ] && [ "$2" = "status" ]; then echo '{"loggedIn":true,"authMethod":"claude.ai","subscriptionType":"pro"}'; exit 0; fi`,
    `if [ "$1" = "login" ] && [ "$2" = "status" ]; then echo "Logged in using ChatGPT" >&2; exit 0; fi`,
    "exit 0",
    "",
  ].join("\n");
}

export interface Nedlastingsvalg {
  claudeVersjon?: string;
  /** Plattformnøkkelen Leiv vil be om (claudePlattform()). */
  claudePlattform: string;
  /** Feil kontrollsum i manifest.zst.json. */
  feilZstSum?: boolean;
  /** Feil kontrollsum for selve programmet i manifest.json. */
  feilProgramSum?: boolean;
  /** Programmet svarer med feil versjon (test-feilet). */
  feilVersjon?: boolean;
  /** `stable` svarer 500 (reserven `latest` brukes). */
  stableNede?: boolean;
  codexVersjon?: string;
  /** codex-package-<mål>.tar.gz */
  codexMal: string;
  /** Erstatter Codex-pakken (for eksempel med farlige stier). */
  codexTar?: Buffer;
  feilCodexSum?: boolean;
  feilSha256Sums?: boolean;
  /** SHA256SUMS mangler linjen for pakken. */
  utenLinjeISha256Sums?: boolean;
  /** Adressen til pakken i kanalen (standard: testserveren selv). */
  codexPakkeadresse?: string;
  /** Ventetid per 64 kB i nedlastingen (for testene av låsen og avbrudd). */
  tregMs?: number;
}

export interface Nedlastingsserver {
  url: string;
  foresporsler: string[];
  stopp: () => Promise<void>;
  /** Endrer valgene mens serveren kjører. */
  valg: Nedlastingsvalg;
}

export async function startNedlastingsserver(valg: Nedlastingsvalg): Promise<Nedlastingsserver> {
  const foresporsler: string[] = [];
  const v: Nedlastingsvalg = valg;
  const claudeFiler = () => {
    const versjon = v.claudeVersjon ?? "2.1.400";
    const program = Buffer.from(falskBinaer(`${v.feilVersjon ? "9.9.9" : versjon} (Claude Code)`));
    const zst = zlib.zstdCompressSync(program);
    return { versjon, program, zst };
  };
  const codexFiler = () => {
    const versjon = v.codexVersjon ?? "0.180.0";
    const tar =
      v.codexTar ??
      lagTar([
        { navn: "bin/", type: "5" },
        { navn: "bin/codex", innhold: falskBinaer(`codex-cli ${versjon}`), modus: 0o755 },
        { navn: "codex-path/", type: "5" },
        { navn: "codex-path/rg", innhold: "#!/bin/sh\n", modus: 0o755 },
        { navn: "codex-package.json", innhold: JSON.stringify({ version: versjon, entrypoint: "bin/codex" }) },
      ]);
    const gz = zlib.gzipSync(tar);
    return { versjon, gz };
  };
  let url = "";
  const server = http.createServer(async (req, res) => {
    const sti = new URL(req.url ?? "/", "http://x").pathname;
    foresporsler.push(sti);
    const send = async (status: number, data: string | Buffer, type = "application/octet-stream") => {
      res.writeHead(status, { "content-type": type, "content-length": Buffer.byteLength(data) });
      if (!v.tregMs || typeof data === "string") return res.end(data);
      // Fila sendes i to deler med pause mellom, så nedlastingen tar tid også når fila er liten.
      const halv = Math.max(1, Math.floor(data.length / 2));
      for (let i = 0; i < data.length; i += Math.min(halv, 65_536)) {
        if (res.destroyed) return;
        res.write(data.subarray(i, i + Math.min(halv, 65_536)));
        await new Promise((r) => setTimeout(r, v.tregMs));
      }
      res.end();
    };
    const c = claudeFiler();
    const plattform = v.claudePlattform;
    if (sti === "/claude/stable") return v.stableNede ? send(500, "nede") : send(200, `${c.versjon}\n`, "text/plain");
    if (sti === "/claude/latest") return send(200, `${c.versjon}\n`, "text/plain");
    if (sti === `/claude/${c.versjon}/manifest.json`) {
      return send(200, JSON.stringify({ version: c.versjon, platforms: { [plattform]: { binary: "claude", checksum: v.feilProgramSum ? sha256("feil") : sha256(c.program), size: c.program.length } } }), "application/json");
    }
    if (sti === `/claude/${c.versjon}/manifest.zst.json`) {
      return send(200, JSON.stringify({ version: c.versjon, platforms: { [plattform]: { binary: "claude.zst", checksum: v.feilZstSum ? sha256("feil") : sha256(c.zst), size: c.zst.length } } }), "application/json");
    }
    if (sti === `/claude/${c.versjon}/${plattform}/claude.zst`) return send(200, c.zst);
    if (sti === `/claude/${c.versjon}/${plattform}/claude`) return send(200, c.program);

    const x = codexFiler();
    const navn = `codex-package-${v.codexMal}.tar.gz`;
    if (sti === "/codex/kanal") {
      return send(
        200,
        JSON.stringify({
          tag_name: `rust-v${x.versjon}`,
          assets: [
            { name: navn, browser_download_url: v.codexPakkeadresse ?? `${url}/codex/${navn}`, digest: `sha256:${v.feilCodexSum ? sha256("feil") : sha256(x.gz)}` },
            { name: "codex-package_SHA256SUMS", browser_download_url: `${url}/codex/SHA256SUMS`, digest: "sha256:x" },
            { name: "codex-package-annet.tar.gz", browser_download_url: "https://evil.example/codex.tar.gz", digest: `sha256:${sha256("x")}` },
          ],
        }),
        "application/json",
      );
    }
    if (sti === `/codex/${navn}`) return send(200, x.gz);
    if (sti === "/codex/SHA256SUMS") return send(200, `${v.utenLinjeISha256Sums ? "" : `${v.feilSha256Sums ? sha256("annen") : sha256(x.gz)}  ${navn}\n`}${sha256("x")}  codex-package-annet.tar.gz\n`, "text/plain");
    return send(404, "finnes ikke", "text/plain");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return {
    url,
    foresporsler,
    valg: v,
    stopp: () =>
      new Promise<void>((r) => {
        server.closeAllConnections?.();
        server.close(() => r());
      }),
  };
}
