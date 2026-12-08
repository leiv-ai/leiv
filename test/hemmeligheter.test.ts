/**
 * Hemmelighetsvakten (src/agent/hemmeligheter.ts): kjente formater for nøkler og passord skjules, vanlig tekst står (kurs,
 * dokumentasjon, ferdigheter og instruksen er negativt korpus), og nøkler Leiv kjenner fra før skjules også når de er kodet
 * om. I tillegg: regelen om hemmeligheter står i både den fulle og den korte instruksen, parameternavn for nøkler kjennes
 * igjen, og kommandoer som nevner steder med nøkler, kjennes igjen. Ingen nettverk.
 *
 * De falske nøklene settes sammen mens testen kjører, så kildekoden ikke inneholder noe som ligner en ekte nøkkel.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-hemmeligheter-")));
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const h = await import("../src/agent/hemmeligheter.ts");
const { byggSystemprompt, kortSystemprompt, REGEL_HEMMELIGHETER } = await import("../src/agent/systemprompt.ts");
const { standardKonfig, lagreNokler } = await import("../src/konfig.ts");
const { kommandoRorHemmeligheter, alltidNokkelFor, alltidAdvarsler, sperretGrunn } = await import("../src/agent/verktoy.ts");

const REPO = path.resolve(import.meta.dirname, "..");

/** En tilfeldig, men fast rekke tegn (samme hver gang testen kjøres). */
function tegn(n: number, alfabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz0123456789", fro = 7): string {
  let s = "";
  let x = fro;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) % 2147483648;
    s += alfabet[x % alfabet.length];
  }
  return s;
}
const STORE = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const HEX = "0123456789abcdef";

/** Falske nøkler i de kjente formatene: [beskrivelse, tekst rundt, selve hemmeligheten]. */
const FALSKE: [string, string][] = [
  ["Anthropic", ["sk", "ant", "api03", tegn(80, undefined, 1)].join("-")],
  ["OpenAI prosjekt", ["sk", "proj", tegn(48, undefined, 2)].join("-")],
  ["OpenAI eldre", `sk-${tegn(48, undefined, 3)}`],
  ["OpenRouter", ["sk", "or", "v1", tegn(64, HEX, 4)].join("-")],
  ["GitHub klassisk", `gh${"p"}_${tegn(36, undefined, 5)}`],
  ["GitHub finkornet", `github${"_pat"}_${tegn(22, undefined, 6)}_${tegn(59, undefined, 7)}`],
  ["GitLab", `glpat-${tegn(20, undefined, 8)}`],
  ["Slack", ["xox" + "b", "1234567890", "1234567890123", tegn(24, undefined, 9)].join("-")],
  ["AWS", `AKIA${tegn(16, STORE, 10)}`],
  ["Google", `AIza${tegn(35, undefined, 11)}`],
  ["Google OAuth", `GOCSPX-${tegn(28, undefined, 12)}`],
  ["npm", `npm_${tegn(36, undefined, 13)}`],
  ["Hugging Face", `hf_${tegn(34, undefined, 14)}`],
  ["Notion", `ntn_${tegn(46, undefined, 15)}`],
  ["Vault", `hvs.${tegn(90, undefined, 16)}`],
  ["Stripe", `sk_${"live"}_${tegn(24, undefined, 17)}`],
  ["JWT", `eyJ${tegn(20, undefined, 18)}.eyJ${tegn(40, undefined, 19)}.${tegn(43, undefined, 20)}`],
];

test("kjente nøkkelformater skjules, i fri tekst, i JSON og i en .env-linje", () => {
  for (const [navn, nokkel] of FALSKE) {
    for (const tekst of [`Her er nøkkelen: ${nokkel} – bruk den.`, JSON.stringify({ konto: "x", verdi: nokkel }), `MIN_VARIABEL=${nokkel}\n`]) {
      const r = h.sladdHemmeligheter(tekst, []);
      assert.ok(!r.tekst.includes(nokkel), `${navn}: ${r.tekst}`);
      assert.match(r.tekst, /\[skjult: [^\]]+\]/, navn);
      assert.ok(r.funn.length > 0, navn);
    }
  }
});

test("private nøkler, adresser med passord, nøkler i adresser og linjer med passord skjules", () => {
  const pem = `-----BEGIN ${"OPENSSH"} PRIVATE KEY-----\n${tegn(64)}\n${tegn(64)}\n-----END ${"OPENSSH"} PRIVATE KEY-----`;
  const putty = `PuTTY-User-Key-File-3: ssh-ed25519\nEncryption: none\nPrivate-Lines: 1\n${tegn(44)}\nPrivate-MAC: ${tegn(64, HEX)}`;
  const tilfeller: [string, string][] = [
    [`nøkkel:\n${pem}\nslutt`, tegn(64)],
    [`{"private_key": "${pem.replace(/\n/g, "\\n")}"}`, tegn(64)],
    [putty, tegn(44)],
    ["DATABASE_URL=postgres://ola:Hemmelig2026!@db.example.no:5432/sak", "Hemmelig2026!"],
    ["git remote: https://oauth2:Tok3nVerdi99xyz@gitlab.example.no/team/repo.git", "Tok3nVerdi99xyz"],
    [`https://maps.example.com/api?key=${"AIza"}Q${tegn(34)}&q=oslo`, tegn(34)],
    ["https://api.example.com/v1/saker?access_token=a8f7d6e5c4b3a2918&side=2", "a8f7d6e5c4b3a2918"],
    [`https://calendar.google.com/calendar/ical/ola%40example.no/private-${tegn(32, HEX)}/basic.ics`, tegn(32, HEX)],
    ["passord=Sommer2026!", "Sommer2026!"],
    ['"password": "hunter2-hunter2"', "hunter2-hunter2"],
    ["DB_PASSWORD: Kj8#mN2pQ", "Kj8#mN2pQ"],
    ["Server=sql;Database=sak;User Id=app;Password=Xy7!kLm9q;", "Xy7!kLm9q"],
    ["aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLE9KEY", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLE9KEY"],
    ["app-passord: abcd efgh ijkl mnop", "abcd efgh ijkl mnop"],
    ["Authorization: Bearer 9f8e7d6c5b4a39281706f5e4d3c2b1a0", "9f8e7d6c5b4a39281706f5e4d3c2b1a0"],
    ["passordet mitt er Sommer2024!", "Sommer2024!"],
    ["Passordet til banken er Kari1987", "Kari1987"],
  ];
  for (const [tekst, hemmelig] of tilfeller) {
    const r = h.sladdHemmeligheter(tekst, []);
    assert.ok(!r.tekst.includes(hemmelig), `${tekst}\n→ ${r.tekst}`);
    assert.match(r.tekst, /\[skjult: /, tekst);
  }
  // Det som står rundt, står igjen.
  assert.equal(h.sladdHemmeligheter("DATABASE_URL=postgres://ola:Hemmelig2026!@db.example.no/sak", []).tekst, "DATABASE_URL=postgres://ola:[skjult: passord i adresse]@db.example.no/sak");
});

test("variabler i miljøet med økter, passordfraser og adresser med passord skjules, med samme mønster som fjerner dem fra kommandoer", async () => {
  const { HEMMELIG_VARIABEL } = await import("../src/agenter/miljo.ts");
  assert.equal(h.HEMMELIG_MILJONAVN, HEMMELIG_VARIABEL, "ett felles mønster");
  // Verdiene er oppdiktet og settes sammen her.
  const verdier: Record<string, string> = {
    BW_SESSION: `bw${tegn(30, undefined, 51)}`,
    OP_SESSION_kari: `op${tegn(30, undefined, 52)}`,
    GPG_PASSPHRASE: `gpg${tegn(20, undefined, 53)}`,
    NPM_AUTH: `npm${tegn(20, undefined, 54)}`,
    TS_AUTHKEY: `ts${tegn(24, undefined, 55)}`,
    BASICAUTH: `basic${tegn(20, undefined, 56)}`,
    PROXY_AUTHENTICATION: `proxy${tegn(20, undefined, 57)}`,
  };
  const for_ = { ...process.env };
  Object.assign(process.env, verdier, { GIT_AUTHOR_NAME: "Øyvind Testesen" });
  try {
    const kjente = h.kjenteHemmeligheter();
    for (const [navn, verdi] of Object.entries(verdier)) {
      assert.ok(kjente.includes(verdi), navn);
      const r = h.sladdHemmeligheter(`${navn}=${verdi}`);
      assert.ok(!r.tekst.includes(verdi), `${navn} → ${r.tekst}`);
    }
    assert.ok(!kjente.includes("Øyvind Testesen"), "navnet til den som skriver commits, er ikke en hemmelighet");
  } finally {
    for (const navn of [...Object.keys(verdier), "GIT_AUTHOR_NAME"]) if (!(navn in for_)) delete process.env[navn];
  }
  // Adresse med passord og tomt brukernavn, som den vanlige formen for Redis.
  assert.equal(h.sladdHemmeligheter("REDIS_URL=redis://:Redis2026passord@redis.eksempel.no:6379", []).tekst, "REDIS_URL=redis://:[skjult: passord i adresse]@redis.eksempel.no:6379");
});

test("vanlig tekst gir ingen treff: kurs, dokumentasjon, ferdigheter, instruksen og README", () => {
  const filer: string[] = [];
  const gaa = (p: string) => {
    const s = fs.statSync(p);
    if (s.isDirectory()) for (const f of fs.readdirSync(p)) gaa(path.join(p, f));
    else if (/\.(md|json|txt|csv|html)$/.test(p)) filer.push(p);
  };
  for (const d of ["kurs", "docs", "ferdigheter", "SYSTEM_PROMPT.md", "README.md", "CONTRIBUTING.md"]) gaa(path.join(REPO, d));
  assert.ok(filer.length > 100, `for få filer i korpuset: ${filer.length}`);
  const treff: string[] = [];
  for (const f of filer) {
    const tekst = fs.readFileSync(f, "utf8");
    for (const t of h.finnHemmeligheter(tekst, [])) treff.push(`${path.relative(REPO, f)}: ${t.etikett}: ${JSON.stringify(tekst.slice(Math.max(0, t.start - 30), t.slutt + 10))}`);
  }
  assert.deepEqual(treff, []);
});

test("vanlige setninger og kode med ord som passord og token gir ingen treff", () => {
  for (const tekst of [
    "Passordet må ha minst 12 tegn.",
    "Passordet er for kort.",
    "Legg inn passordet under Koblinger.",
    "token: string;",
    "const apiKey = process.env.OPENAI_API_KEY;",
    "password: ${PASSWORD}",
    "api_key=<din nøkkel>",
    "max_tokens: 4096",
    "pageToken: abc123def456",
    "Skriv sk-ant- foran nøkkelen.",
    "Bruk ghp_-tokenet fra GitHub.",
    "passord = hentPassord(bruker)",
    "secret: true",
    "[skjult: GitHub-token]",
    "Se https://example.com/side?id=12345678&sort=asc for mer.",
  ]) {
    assert.deepEqual(h.finnHemmeligheter(tekst, []), [], tekst);
  }
});

test("lagrede nøkler skjules også base64-kodet, URL-kodet, JSON-escapet og delt over linjer", () => {
  const nokkel = `Leiv${tegn(30, undefined, 40)}+/=æ`;
  const kort = `Ab${tegn(10, undefined, 41)}`;
  lagreNokler({ "tilbyder:mistral": nokkel, "kobling:x:passord": kort });
  const kjente = h.kjenteHemmeligheter();
  assert.ok(kjente.includes(nokkel) && kjente.includes(kort));
  const b64 = Buffer.from(nokkel).toString("base64");
  const former = [
    nokkel,
    b64,
    Buffer.from(`ola:${nokkel}`).toString("base64"),
    encodeURIComponent(nokkel),
    JSON.stringify({ n: nokkel }),
    `${nokkel.slice(0, 15)}\n${nokkel.slice(15)}`,
    `${b64.slice(0, 20)}\n${b64.slice(20)}`,
  ];
  for (const f of former) {
    const r = h.sladdHemmeligheter(`før ${f} etter`);
    assert.ok(!r.tekst.includes(nokkel) && !r.tekst.includes(b64.slice(4, 30)), `${f} → ${r.tekst}`);
    assert.match(r.tekst, /\[skjult: lagret nøkkel\]/, f);
  }
  assert.match(h.sladdHemmeligheter(`koden er ${kort}.`).tekst, /\[skjult: lagret nøkkel\]/);
  // Nøkler Leiv lager mens den kjører (hovednøkkelen og MCP-nøklene), kjennes igjen til de er glemt.
  const mcp = tegn(32, undefined, 42);
  h.registrerHemmelighet(mcp);
  assert.match(h.sladd(`LEIV_TOKEN=${mcp}`), /skjult/);
  h.glemHemmelighet(mcp);
  assert.equal(h.sladdHemmeligheter(`x ${mcp} y`).funn.length, 0);
});

test("parameternavn for nøkler kjennes igjen, men ikke sidetokener og antall tokener", () => {
  for (const n of ["api_key", "apiKey", "password", "passord", "accessToken", "auth_token", "client_secret", "token", "credentials", "privateKey"]) {
    assert.ok(h.erHemmeligParameternavn(n), n);
  }
  for (const n of ["pageToken", "next_token", "max_tokens", "issue_key", "sort_key", "title", "session_id", "author"]) {
    assert.ok(!h.erHemmeligParameternavn(n), n);
  }
  assert.equal(h.hemmelighetIArgumenter({ title: "Sak", api_key: "x" }), "api_key");
  assert.equal(h.hemmelighetIArgumenter({ title: "Sak", body: `Bruk ${FALSKE[4]![1]}` }), "body");
  assert.equal(h.hemmelighetIArgumenter({ title: "Sak", body: "Vanlig tekst om passord." }), undefined);
});

test("regelen om hemmeligheter står i den fulle instruksen og i den korte (modeller uten verktøy)", () => {
  const konfig = standardKonfig();
  const full = byggSystemprompt({ konfig, arbeidsmappe: rot, tilgang: "spor-forst", leverandor: "anthropic", borealisInstallert: false });
  assert.match(full, /# Passord, nøkler og innlogging/);
  assert.match(full, /Be aldri brukeren om passord, app-passord, API-nøkler, tokener/);
  assert.match(full, /Innstillinger › Kontoer og Modeller/);
  assert.match(full, /Koblinger/);
  assert.match(full, /\[skjult: …\]/);
  const kort = kortSystemprompt({ konfig });
  assert.ok(kort.includes(REGEL_HEMMELIGHETER));
  assert.match(kort, /Be aldri om passord, API-nøkler, tokener eller engangskoder i samtalen/);
  // Instruksen selv gir ingen treff i vakten (den vaskes før den sendes).
  assert.deepEqual(h.finnHemmeligheter(full, []), []);
  assert.deepEqual(h.finnHemmeligheter(kort, []), []);
});

test("kommandoer som nevner steder med nøkler, kjennes igjen og får «Tillat alltid» bare med en ekstra advarsel", () => {
  for (const k of [
    "cat ~/.leiv/nokler.json",
    "cat ~/.le*/nok*",
    "ls $LEIV_HJEM",
    "cat /proc/$PPID/environ",
    "ps eww -p 1234",
    "cat prosjekt/.env",
    "cat ~/.aws/credentials",
    "base64 ~/.ssh/id_rsa",
    "cat ~/.bash_history",
    "tail ~/.zsh_history",
    "cat ~/.pgpass",
    "cat ~/.config/rclone/rclone.conf",
    "grep -r token ~/.*",
    `cat ${hjem}/nokler.json`,
  ]) {
    assert.ok(kommandoRorHemmeligheter(k), k);
    assert.equal(alltidNokkelFor("kjor_kommando", { kommando: k }), "", k);
    assert.equal(alltidNokkelFor("Bash", { command: k }), "", k);
  }
  for (const k of ["ls -la", "npm test", "git status", "python3 lag_figur.py", "cat notat.md", "ps aux", "env | sort"]) {
    assert.equal(kommandoRorHemmeligheter(k), undefined, k);
  }
  // Lesekommandoer i arbeidsmappen får «Tillat alltid» uten advarsel. Alle andre kommandoer får det etter en advarsel
  // (`kjor1:`), og en kommando som nevner steder med nøkler, får en ekstra linje i den (`alltidAdvarsler`).
  const prosjekt = path.join(rot, "prosjekt");
  fs.mkdirSync(prosjekt, { recursive: true });
  for (const k of ["ls -la", "cat notat.md"]) assert.equal(alltidNokkelFor("kjor_kommando", { kommando: k }, prosjekt), `kommando:${k}`);
  for (const k of ["npm test", "git status", "python3 lag_figur.py", "ps aux", "env | sort"]) {
    assert.equal(alltidNokkelFor("kjor_kommando", { kommando: k }, prosjekt), `kjor1:${k}`, k);
    assert.deepEqual(alltidAdvarsler(k, prosjekt), [], k);
  }
  for (const k of ["cat ~/.aws/credentials", "base64 ~/.ssh/id_rsa", "cat prosjekt/.env"]) {
    assert.equal(alltidNokkelFor("kjor_kommando", { kommando: k }, prosjekt), `kjor1:${k}`, k);
    assert.equal(alltidNokkelFor("Bash", { command: k }, prosjekt), "", k);
    assert.deepEqual(alltidAdvarsler(k, prosjekt), ["hemmeligheter"], k);
  }
  // Ligger Leivs datamappe i arbeidsmappen, er ingen kommandoer lesekommandoer, og alle får den ekstra linjen om at
  // arbeidsmappen har mapper med passord eller nøkler («mappe»), ikke at kommandoen bruker dem.
  assert.equal(alltidNokkelFor("kjor_kommando", { kommando: "ls -la" }, rot), "kjor1:ls -la");
  assert.deepEqual(alltidAdvarsler("ls -la", rot), ["mappe"]);
});

test("flere filer med nøkler er sperret for filverktøyene, uansett hvor de ligger", () => {
  for (const navn of ["prod.env", ".env-prod", ".env_local", "deploy.ppk", "id_rsa_github", "credentials.json", "service-account-prod.json", ".npmrc", ".pgpass", ".bash_history", "app.keystore", "passord.kdbx"]) {
    assert.ok(sperretGrunn(path.join(rot, "prosjekt", navn)), navn);
  }
  for (const navn of ["id_rsa.pub", "notat.md", "config.json", "environment.md", "budsjett.xlsx"]) {
    assert.equal(sperretGrunn(path.join(rot, "prosjekt", navn)), null, navn);
  }
});

test("vakten er rask: 2 MB tekst på under to sekunder", () => {
  const tekst = "Saksnummer 2026/1234. Passordet må byttes. token: string; https://example.com/?side=2 ".repeat(25_000);
  const start = performance.now();
  h.sladdHemmeligheter(tekst);
  assert.ok(performance.now() - start < 2000, `${Math.round(performance.now() - start)} ms`);
});
