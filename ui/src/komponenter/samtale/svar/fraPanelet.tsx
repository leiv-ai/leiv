/*
 * Det svaret bruker fra panelet «Filer»: farger i kodeblokker
 * (`filvisning/farger.ts`) og lysbildekortet (`filvisning/Lysbildekort.tsx`). Begge lastes latt med import(), så
 * highlight.js og lysbildekortet havner i egne biter. Kan ikke fargene lastes, får kodeblokkene ingen farger, og feiler
 * lysbildekortet, blir det et vanlig filkort.
 */
import { Component, Suspense, lazy, useEffect, useState, type ReactNode } from "react";
import type { Fargelegg } from "../../../filvisning/farger";
import type { TurFil } from "../../../filvisning/typer";
import { Filkort } from "./Filkort";

/* ---------- Farger i kodeblokker ---------- */
let fargelegger: Fargelegg | undefined;
let fargerLaster: Promise<Fargelegg | undefined> | undefined;

function lastFargelegg(): Promise<Fargelegg | undefined> {
  if (fargelegger) return Promise.resolve(fargelegger);
  fargerLaster ??= import("../../../filvisning/farger")
    .then((m) => m.lastFarger())
    .then((f) => (fargelegger = f))
    .catch(() => {
      fargerLaster = undefined;
      return undefined;
    });
  return fargerLaster;
}

/** Farger til kodeblokkene når svaret har en kodeblokk med språk. Undefined til de er lastet. */
export function useFargelegg(trengs: boolean): Fargelegg | undefined {
  const [f, settF] = useState<Fargelegg | undefined>(() => fargelegger);
  useEffect(() => {
    if (!trengs || f) return;
    let aktiv = true;
    void lastFargelegg().then((ny) => {
      if (aktiv && ny) settF(() => ny);
    });
    return () => {
      aktiv = false;
    };
  }, [trengs, f]);
  return trengs ? f : undefined;
}

/* ---------- Lysbildekortet ---------- */
export interface LysbildeplassProps {
  /** Stien slik modellen skrev den, eller stien fra turen. */
  ra: string;
  grunnmappe?: string;
  /** Fra Filer-raden: navn, størrelse og «Ny» eller «Endret». */
  turfil?: TurFil;
}

const Reserve = (p: LysbildeplassProps) => <Filkort ra={p.ra} grunnmappe={p.grunnmappe} turfil={p.turfil} />;

const Lysbildekort = lazy(() => import("../../../filvisning/Lysbildekort"));

/** Feiler lysbildekortet, står filkortet i stedet. */
class Reservegrense extends Component<{ reserve: ReactNode; children: ReactNode }, { feil: boolean }> {
  state = { feil: false };
  static getDerivedStateFromError() {
    return { feil: true };
  }
  render() {
    return this.state.feil ? this.props.reserve : this.props.children;
  }
}

/** Lysbildekortet for én pptx eller PDF i svaret, eller et filkort til det er lastet (og når det mangler). */
export function Lysbildeplass(p: LysbildeplassProps) {
  const reserve = <Reserve {...p} />;
  return (
    <Reservegrense reserve={reserve}>
      <Suspense fallback={reserve}>
        <Lysbildekort {...p} />
      </Suspense>
    </Reservegrense>
  );
}

/* ---------- Figurkortet og HTML-kortet ---------- */
export interface VisningsplassProps {
  /** Stien slik modellen skrev den, eller stien fra turen. */
  ra: string;
  grunnmappe?: string;
  turfil?: TurFil;
  /** Tittelen fra Markdown («Figur 1: …»). */
  tittel?: string;
  /** Teksten i hakeparentesene (beskrivelsen). */
  alt?: string;
  arbeider?: boolean;
}

const Figurkort = lazy(() => import("./Figurkort"));
const HtmlKort = lazy(() => import("./HtmlKort"));

/** Figurkortet for en `.vl.json`, eller et filkort til det er lastet (og når det feiler). */
export function Figurplass(p: VisningsplassProps) {
  const reserve = <Reserve {...p} />;
  return (
    <Reservegrense reserve={reserve}>
      <Suspense fallback={reserve}>
        <Figurkort {...p} />
      </Suspense>
    </Reservegrense>
  );
}

/** HTML-kortet for en `.html`, eller et filkort til det er lastet (og når det feiler). */
export function Htmlplass(p: VisningsplassProps) {
  const reserve = <Reserve {...p} />;
  return (
    <Reservegrense reserve={reserve}>
      <Suspense fallback={reserve}>
        <HtmlKort {...p} />
      </Suspense>
    </Reservegrense>
  );
}
