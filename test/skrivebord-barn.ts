/**
 * Hjelper for test/skrivebord-cli.test.ts (ikke en test i seg selv): starter serveren slik «start --skrivebord» gjør,
 * og svarer på { type: "miljo?" } med det testen trenger å se inne i prosessen. Startes med fork() og IPC.
 */
import { startSkrivebordsserver } from "../src/skrivebord/inngang.ts";

const instans = await startSkrivebordsserver({ forstePort: Number(process.env.FORSTE_PORT) || undefined });
process.on("message", (m: unknown) => {
  if ((m as { type?: string } | null)?.type !== "miljo?") return;
  process.send?.({
    type: "miljo",
    ELECTRON_RUN_AS_NODE: process.env.ELECTRON_RUN_AS_NODE ?? null,
    LEIV_SKRIVEBORD: process.env.LEIV_SKRIVEBORD ?? null,
    npm_config_cafile: process.env.npm_config_cafile ?? null,
    token: instans.token,
  });
});
