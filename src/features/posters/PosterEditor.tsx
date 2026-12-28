"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AccountButton from "../../../components/AccountButton";
import DataSelector from "../../../components/dataSelectors/DataSelector";
import EditToggle from "../../../components/editToggle";
import OpenForPrintButton from "../../../components/printButton";
import SaveStatus from "../../../components/SaveStatus";
import { ApiError } from "../../lib/api/apiFetch";
import type { IPattern } from "../../types";
import { useSession } from "../auth/api";
import { usePoster, usePosterId, useSavePoster } from "./api";
import type { PosterLayout } from "./layouts/names";
import PosterBigFrameNoLogo from "./layouts/posterBigFrameNoLogo";
import PosterFullMapLogo from "./layouts/posterFullMapLogo";
import PosterGeoLogo from "./layouts/posterGeoLogo";
import PosterGeoLogoA0 from "./layouts/posterGeoLogoA0";
import PosterGeoLogoHorizontal from "./layouts/posterGeoLogoHorizontal";
import PosterGeoNoLogo from "./layouts/posterGeoNoLogo";
import { PosterContext } from "./PosterContext";
import type { PatternSelection } from "./patterns";
import type {
  PosterLayoutProps,
  RouteData,
  RouteDesignConfig,
  StopDataFromDB,
} from "./types";

const LAYOUT_COMPONENTS: Record<
  PosterLayout,
  (props: PosterLayoutProps) => React.ReactNode
> = {
  posterBigFrameNoLogo: PosterBigFrameNoLogo,
  posterFullMapLogo: PosterFullMapLogo,
  posterGeoLogo: PosterGeoLogo,
  posterGeoLogoA0: PosterGeoLogoA0,
  posterGeoLogoHorizontal: PosterGeoLogoHorizontal,
  posterGeoNoLogo: PosterGeoNoLogo,
};

interface PatternFeature {
  properties: { route_id: string; route_long_name: string };
}

interface PosterEditorProps {
  layout: PosterLayout;
  routeID: string;
  routeData: RouteData;
  routeDesignConfig: RouteDesignConfig;
  isPrintMode: boolean;
}

export default function PosterEditor({
  layout,
  routeID,
  routeData,
  routeDesignConfig,
  isPrintMode,
}: PosterEditorProps) {
  const [isInEditMode, setIsInEditMode] = useState(!isPrintMode);
  const [stopDataFromDB, setStopDataFromDB] = useState<StopDataFromDB>({});
  // The DB stores only true/false per pattern (route ID).
  const [displsyedPatternsFromDB, setDisplsyedPatternsFromDB] =
    useState<PatternSelection>({});
  const [patternsForSelection, setPatternsForSelection] = useState<
    IPattern[] | null
  >(null);

  const { data: posterID, error: posterIdError } = usePosterId(layout, routeID);
  const { data: poster, error: posterError } = usePoster(posterID);
  const savePoster = useSavePoster(posterID);
  const { data: user } = useSession();
  const canEdit = Boolean(user && poster?.ownerId === user.uid);
  if (posterIdError) {
    console.error("Can't find or create the poster", posterIdError);
  }
  if (posterError) console.error("Can't load the poster", posterError);

  /** Turns on the patterns the DB has selected, from the route's patterns. */
  const handlePatternsOnLoad = useCallback(
    (selectedPatternsFromDB: PatternSelection | undefined) => {
      if (!selectedPatternsFromDB) return;
      const allPatterns = (routeData.patterns ?? []) as PatternFeature[];
      setPatternsForSelection(
        allPatterns.map((p) => ({
          patternId: p.properties.route_id,
          patternName: p.properties.route_long_name,
          toDisplay:
            selectedPatternsFromDB[p.properties.route_id]?.toDisplay === true,
        })),
      );
      setDisplsyedPatternsFromDB(selectedPatternsFromDB);
    },
    [routeData],
  );

  useEffect(() => {
    if (!poster) return;
    setStopDataFromDB(poster.stops);
    handlePatternsOnLoad(
      Object.keys(poster.patterns).length > 0 ? poster.patterns : undefined,
    );
  }, [poster, handlePatternsOnLoad]);

  const handlePatternSelection = (selected: IPattern[] | null) => {
    if (!selected) return;
    setPatternsForSelection(selected);
    const displayedPatterns = selected.reduce<PatternSelection>((result, p) => {
      result[p.patternId] = { toDisplay: p.toDisplay === true };
      return result;
    }, {});
    setDisplsyedPatternsFromDB(displayedPatterns);
    savePoster.mutate({ patterns: displayedPatterns });
  };

  const context = useMemo(() => ({ posterID, canEdit }), [posterID, canEdit]);

  if (posterIdError instanceof ApiError && posterIdError.status === 401) {
    return (
      <div>
        <p>This poster doesn't exist yet. Sign in to create it.</p>
        <AccountButton />
      </div>
    );
  }
  if (!poster) return null;

  const Layout = LAYOUT_COMPONENTS[layout];
  const posterElement = (
    <Layout
      routeData={routeData}
      routeDesignConfig={routeDesignConfig}
      isInEditMode={canEdit && isInEditMode}
      isPrintMode={isPrintMode}
      stopDataFromDB={stopDataFromDB}
      posterID={posterID}
      displsyedPatternsFromDB={displsyedPatternsFromDB}
    />
  );

  return (
    <PosterContext.Provider value={context}>
      {isPrintMode ? (
        posterElement
      ) : (
        <>
          {canEdit && patternsForSelection && (
            <DataSelector
              routeData={routeData}
              patternsForSelection={patternsForSelection}
              setPatternsForSelection={handlePatternSelection}
            />
          )}
          {canEdit && (
            <EditToggle
              isInEditMode={isInEditMode}
              setIsInEditMode={setIsInEditMode}
            />
          )}
          <OpenForPrintButton />
          <AccountButton />
          {canEdit ? (
            <SaveStatus />
          ) : (
            <p>
              {poster.ownerId
                ? "View only: only this poster's owner can edit it."
                : "View only: this poster has no owner yet."}
            </p>
          )}
          <div>{posterElement}</div>
        </>
      )}
    </PosterContext.Provider>
  );
}
