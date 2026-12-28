"use client";

import { Button, Flex, Text } from "theme-ui";
import { useSession, useSignIn, useSignOut } from "../src/features/auth/api";

/** "Sign in with Google", or the user's name and "Sign out". */
export default function AccountButton() {
  const { data: user, isPending } = useSession();
  const signIn = useSignIn();
  const signOut = useSignOut();

  if (isPending) return null;
  if (!user) {
    return (
      <Flex sx={{ gap: 2, alignItems: "center" }}>
        <Button onClick={() => signIn.mutate()} disabled={signIn.isPending}>
          Sign in with Google
        </Button>
        {signIn.isError && (
          <Text sx={{ color: "primary" }}>Sign-in failed</Text>
        )}
      </Flex>
    );
  }
  return (
    <Flex sx={{ gap: 2, alignItems: "center" }}>
      <Text>{user.name ?? user.email}</Text>
      <Button onClick={() => signOut.mutate()} disabled={signOut.isPending}>
        Sign out
      </Button>
    </Flex>
  );
}
