"use client";

import { useRouter } from "next/navigation";
import { Button, Text } from "theme-ui";
import { useSession } from "../src/features/auth/api";
import { useCreatePoster } from "../src/features/posters/api";
import AccountButton from "./AccountButton";

/** Creates a poster for a layout and route, then opens it. */
export default function CreatePosterButton({
  layout,
  routeId,
}: {
  layout: string;
  routeId: string;
}) {
  const router = useRouter();
  const { data: user } = useSession();
  const create = useCreatePoster();
  if (!user) return <AccountButton />;
  return (
    <>
      <Button
        disabled={create.isPending}
        onClick={() =>
          create.mutate(
            { layout, routeId },
            { onSuccess: (id) => router.push(`/posters/${id}`) },
          )
        }
      >
        Create poster
      </Button>
      {create.isError && (
        <Text sx={{ color: "primary" }}> Could not create the poster.</Text>
      )}
    </>
  );
}
