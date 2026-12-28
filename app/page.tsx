import Link from "next/link";
import AccountButton from "../components/AccountButton";

export default function Home() {
  return (
    <main>
      <h1>Transit Life</h1>
      <AccountButton />
      <p>
        <Link href="/posters">My posters</Link> ·{" "}
        <Link href="/routeSelector">Browse routes</Link>
      </p>
    </main>
  );
}
