/*
 * Linjediff til «Vis» på «Endre …?» og «Overskrive …?» (Logg.tsx). Egen fil, så den kan testes uten grensesnittet.
 */
export type DiffOp = { t: "lik" | "ut" | "inn"; v: string };

/** Ved likt LCS-tall velges «ut»: − kommer før + i hver endret blokk, som i filmen og vanlige diffvisninger. */
export function diff(a: string[], b: string[]): DiffOp[] {
  const n = a.length;
  const m = b.length;
  if (n * m > 1_000_000) return [...a.map((v) => ({ t: "ut" as const, v })), ...b.map((v) => ({ t: "inn" as const, v }))];
  const bredde = m + 1;
  const tab = new Uint32Array((n + 1) * bredde);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      tab[i * bredde + j] = a[i] === b[j] ? tab[(i + 1) * bredde + j + 1] + 1 : Math.max(tab[(i + 1) * bredde + j], tab[i * bredde + j + 1]);
    }
  }
  const ut: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      ut.push({ t: "lik", v: a[i] });
      i++;
      j++;
    } else if (j < m && (i === n || tab[i * bredde + j + 1] > tab[(i + 1) * bredde + j])) ut.push({ t: "inn", v: b[j++] });
    else ut.push({ t: "ut", v: a[i++] });
  }
  return ut;
}
