import type { Metadata } from "next";
import Link from "next/link";
import AccountButton from "../../components/AccountButton";
import NewPosterForm from "../../components/NewPosterForm";
import { POSTER_LAYOUTS } from "../../src/features/posters/layouts/names";
import { getSessionUser } from "../../src/server/auth/session";
import { listRouteIDs } from "../../src/server/posters/loadPosterData";
import { listPostersOf } from "../../src/server/posters/repository";

export const metadata: Metadata = { title: "My posters" };

export default async function MyPostersPage() {
  const user = await getSessionUser();
  if (!user) {
    return (
      <main>
        <h1>My posters</h1>
        <p>Sign in to see and create your posters.</p>
        <AccountButton />
      </main>
    );
  }
  const [posters, routeIds] = await Promise.all([
    listPostersOf(user.uid),
    listRouteIDs(),
  ]);
  return (
    <main>
      <h1>My posters</h1>
      <AccountButton />
      <h2>New poster</h2>
      <NewPosterForm layouts={POSTER_LAYOUTS} routeIds={routeIds} />
      <h2>Your posters</h2>
      {posters.length === 0 ? (
        <p>You have no posters yet.</p>
      ) : (
        <ul>
          {posters.map((poster) => (
            <li key={poster.id}>
              <Link href={`/posters/${poster.id}`}>
                {poster.routeId} · {poster.layout}
              </Link>
              {poster.updated && ` · changed ${poster.updated.slice(0, 10)}`}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
