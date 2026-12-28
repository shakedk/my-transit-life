"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Box, Button, Label, Select, Text } from "theme-ui";
import { useCreatePoster } from "../src/features/posters/api";

interface NewPosterFormProps {
  layouts: readonly string[];
  routeIds: string[];
}

/** Picks a layout and a route, creates the poster, and opens it. */
export default function NewPosterForm({
  layouts,
  routeIds,
}: NewPosterFormProps) {
  const router = useRouter();
  const create = useCreatePoster();
  const [layout, setLayout] = useState(layouts[0] ?? "");
  const [routeId, setRouteId] = useState(routeIds[0] ?? "");
  return (
    <Box
      as="form"
      onSubmit={(event) => {
        event.preventDefault();
        create.mutate(
          { layout, routeId },
          { onSuccess: (id) => router.push(`/posters/${id}`) },
        );
      }}
      sx={{ display: "flex", gap: 2, alignItems: "end", flexWrap: "wrap" }}
    >
      <Box>
        <Label htmlFor="layout">Layout</Label>
        <Select
          id="layout"
          value={layout}
          onChange={(e) => setLayout(e.target.value)}
        >
          {layouts.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </Select>
      </Box>
      <Box>
        <Label htmlFor="route">Route</Label>
        <Select
          id="route"
          value={routeId}
          onChange={(e) => setRouteId(e.target.value)}
        >
          {routeIds.map((id) => (
            <option key={id}>{id}</option>
          ))}
        </Select>
      </Box>
      <Button type="submit" disabled={create.isPending}>
        New poster
      </Button>
      {create.isError && (
        <Text sx={{ color: "primary" }}>
          Could not create it. This route may have no design for this layout.
        </Text>
      )}
    </Box>
  );
}
