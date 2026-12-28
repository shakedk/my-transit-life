import Link from "next/link";

export default function Home() {
  return (
    <main>
      <h1>Transit Life</h1>
      <p>
        <Link href="/routeSelector">Choose a route</Link>
      </p>
    </main>
  );
}
