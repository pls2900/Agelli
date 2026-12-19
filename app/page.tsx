import Link from "next/link";

export default function Home() {
  return (
    <>
      <h1>Små marker. Stærke fællesskaber.</h1>
      <p className="muted">
        Agelli samler små regenerative gårde, køkkener og lokale fragtmænd. Gårdene får CSA-medlemmer og
        samlede leverancer til restauranter, og pengene fordeles automatisk.
      </p>
      <div className="grid">
        <div className="card">
          <h2>Gård</h2>
          <p className="muted">Opret din gård, sæt udbetalinger op og åbn din CSA for medlemmer.</p>
        </div>
        <div className="card">
          <h2>Køkken</h2>
          <p className="muted">Bestil råvarer fra flere gårde i én levering og få én faktura.</p>
        </div>
        <div className="card">
          <h2>Fragt</h2>
          <p className="muted">Byd på lokale leveringer med elvarebil og få betaling ved levering.</p>
        </div>
      </div>
      <Link className="btn" href="/login">Log ind eller opret dig</Link>
    </>
  );
}
