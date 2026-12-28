import type { GetServerSidePropsContext } from "next";
import Head from "next/head";
import { useRouter } from "next/router";
import React, {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { TransformComponent, TransformWrapper } from "react-zoom-pan-pinch";
import DataSelector from "../../components/dataSelectors/DataSelector";
import EditToggle from "../../components/editToggle";
import OpenForPrintButton from "../../components/printButton";
import { server } from "../../config";
import {
  usePoster,
  usePosterId,
  useSavePoster,
} from "../../src/features/posters/api";
import PosterBigFrameNoLogo from "../../src/features/posters/layouts/posterBigFrameNoLogo";
import PosterFullMapLogo from "../../src/features/posters/layouts/posterFullMapLogo";
import PosterGeoLogo from "../../src/features/posters/layouts/posterGeoLogo";
import PosterGeoLogoA0 from "../../src/features/posters/layouts/posterGeoLogoA0";
import PosterGeoLogoHorizontal from "../../src/features/posters/layouts/posterGeoLogoHorizontal";
import PosterGeoNoLogo from "../../src/features/posters/layouts/posterGeoNoLogo";
import type { PatternSelection } from "../../src/features/posters/patterns";
import { readPatternSelection } from "../../src/features/posters/patterns";
import type { StopDataFromDB } from "../../src/features/posters/types";
import type { IPattern } from "../../src/types";

export async function getServerSideProps(context: GetServerSidePropsContext) {
  const routeID = String(context.query.routeID);
  const posterType = String(context.query.posterType);
  const routeData = await fetch(`${server}/api/routeData?routeID=${routeID}`);

  const routeDesignConfig = await fetch(
    `${server}/api/routeDesignConfig${posterType.replace(
      "poster",
      "",
    )}?routeID=${routeID}`,
  );

  const routeDataJson = await routeData.json();
  const routeDesignConfigJson = await routeDesignConfig.json();
  return {
    props: {
      routeData: routeDataJson,
      routeDesignConfig: routeDesignConfigJson,
    }, // will be passed to the page component as props
  };
}

interface PosterPageProps {
  routeData: { routeData: string };
  routeDesignConfig: { routeData: string };
}

export default function Page(props: PosterPageProps) {
  const router = useRouter();
  const { routeID } = router.query;
  const { posterType } = router.query;
  const routeData = JSON.parse(props.routeData.routeData);
  const routeDesignConfig = JSON.parse(props.routeDesignConfig.routeData);
  const [isLoading, setIsLoading] = useState(true);

  const PosterTemaple = () => {
    const isPrintMode = router.query.printMode === "true";

    const [isInEditMode, setIsInEditMode] = useState(!isPrintMode);
    const { data: posterID, error: posterIdError } = usePosterId(
      posterType as string | undefined,
      routeID as string | undefined,
    );
    const { data: poster, error: posterError } = usePoster(posterID);
    const savePoster = useSavePoster(posterID);
    if (posterIdError)
      console.error("Can't find or create the poster", posterIdError);
    if (posterError) console.error("Can't load the poster", posterError);
    const [stopDataFromDB, setStopDataFromDB] = useState<StopDataFromDB>({});
    // DB returneד only true/false for which pattern (route id) to display
    // Might be able to remove this down the road.
    const [displsyedPatternsFromDB, setDisplsyedPatternsFromDB] =
      useState<PatternSelection>({});
    const [patternsForSelection, setPatternsForSelection] = useState<
      IPattern[] | null
    >(null);

    /**
     * Get pattern options from routeData and selected patterns from
     * DB and turn on respective patterns
     */
    const handlePatternsOnLoad = useCallback(
      (selectedPatternsFromDB: PatternSelection | undefined) => {
        const allPatterns = routeData.patterns as {
          properties: { route_id: string; route_long_name: string };
        }[];
        if (!selectedPatternsFromDB) {
          return;
        }
        setPatternsForSelection(
          allPatterns.map((p) => ({
            patternId: p.properties.route_id,
            patternName: p.properties.route_long_name,
            toDisplay:
              selectedPatternsFromDB[p.properties.route_id]?.toDisplay === true,
          })),
        );

        setDisplsyedPatternsFromDB(selectedPatternsFromDB || {});
      },
      [],
    );
    //

    const handlePatternSelection = (
      updatedPatternsWithSelection: IPattern[] | null,
    ) => {
      if (!updatedPatternsWithSelection) return;
      setPatternsForSelection(updatedPatternsWithSelection);

      const displayedPatterns =
        updatedPatternsWithSelection.reduce<PatternSelection>((result, p) => {
          result[p.patternId] = { toDisplay: p.toDisplay === true };
          return result;
        }, {});
      setDisplsyedPatternsFromDB(displayedPatterns);
      // Each value is already { toDisplay: boolean }; nesting it again was a bug.
      savePoster.mutate({ posterID, patterns: displayedPatterns });
    };
    useEffect(() => {
      if (!poster) return;
      setStopDataFromDB(poster.stops || {});
      handlePatternsOnLoad(
        poster.patterns ? readPatternSelection(poster.patterns) : undefined,
      );
      setIsLoading(false);
    }, [poster, handlePatternsOnLoad]);

    const getPosterByType = useCallback(
      (
        posterType: string,
        routeData: any,
        routeDesignConfig: object,
        isInEditMode: boolean,
        isPrintMode: boolean,
      ) => {
        switch (posterType.toLocaleLowerCase()) {
          case "PosterGeoLogoHorizontal".toLocaleLowerCase():
            return (
              <PosterGeoLogoHorizontal
                routeData={routeData}
                routeDesignConfig={routeDesignConfig}
                isInEditMode={isInEditMode}
                isPrintMode={isPrintMode}
                stopDataFromDB={stopDataFromDB}
                posterID={posterID}
                displsyedPatternsFromDB={displsyedPatternsFromDB}
              />
            );
          case "PosterBigFrameNoLogo".toLocaleLowerCase():
            return (
              <PosterBigFrameNoLogo
                routeData={routeData}
                routeDesignConfig={routeDesignConfig}
                isInEditMode={isInEditMode}
                isPrintMode={isPrintMode}
                stopDataFromDB={stopDataFromDB}
                posterID={posterID}
                displsyedPatternsFromDB={displsyedPatternsFromDB}
              />
            );
          case "PosterFullMapLogo".toLocaleLowerCase():
            return (
              <PosterFullMapLogo
                routeData={routeData}
                routeDesignConfig={routeDesignConfig}
                isInEditMode={isInEditMode}
                isPrintMode={isPrintMode}
                stopDataFromDB={stopDataFromDB}
                posterID={posterID}
                displsyedPatternsFromDB={displsyedPatternsFromDB}
              />
            );
          case "PosterGeoLogo".toLocaleLowerCase():
            return (
              <PosterGeoLogo
                routeData={routeData}
                routeDesignConfig={routeDesignConfig}
                isInEditMode={isInEditMode}
                isPrintMode={isPrintMode}
                stopDataFromDB={stopDataFromDB}
                posterID={posterID}
                displsyedPatternsFromDB={displsyedPatternsFromDB}
              />
            );
          case "PosterGeoLogoA0".toLocaleLowerCase():
            return (
              <div>
                <PosterGeoLogoA0
                  routeData={routeData}
                  routeDesignConfig={routeDesignConfig}
                  isInEditMode={isInEditMode}
                  isPrintMode={isPrintMode}
                  stopDataFromDB={stopDataFromDB}
                  posterID={posterID}
                  displsyedPatternsFromDB={displsyedPatternsFromDB}
                />
              </div>
            );
          case "PosterGeoNoLogo".toLocaleLowerCase():
            return (
              <PosterGeoNoLogo
                routeData={routeData}
                routeDesignConfig={routeDesignConfig}
                isInEditMode={isInEditMode}
                isPrintMode={isPrintMode}
                stopDataFromDB={stopDataFromDB}
                posterID={posterID}
                displsyedPatternsFromDB={displsyedPatternsFromDB}
              />
            );
          default:
            return null;
        }
      },
      [routeID, isInEditMode, displsyedPatternsFromDB, stopDataFromDB],
    );

    const intialZoomScale = 0.2;

    const editPosterTemplate = (
      <>
        {patternsForSelection && (
          <DataSelector
            routeData={routeData}
            patternsForSelection={patternsForSelection}
            setPatternsForSelection={handlePatternSelection}
          />
        )}
        <Head>
          <title>{routeID}</title>
        </Head>
        <EditToggle
          isInEditMode={isInEditMode}
          setIsInEditMode={setIsInEditMode}
        />
        <OpenForPrintButton />
        {/* <div
          style={{
            height: `${intialZoomScale * 7016 + 50}px`,
            width: `${intialZoomScale * 4960 + 50}px`,
            overflow: "hidden",
            border: "20px solid red",
          }}
        >
          <TransformWrapper
            initialScale={intialZoomScale}
            panning={{
              disabled: true,
            }}
            limitToBounds={true}
            minScale={0.2}
            maxScale={0.5}
            wheel={{ disabled: true }}
            pinch={{ disabled: true }}
            alignmentAnimation={{ disabled: true }}
            velocityAnimation={{ disabled: true }}
            zoomAnimation={{ disabled: true }}
            doubleClick={{ disabled: true }}
          >
            {({ zoomIn, zoomOut, resetTransform, ...rest }) => (
              <>
                <div className="tools">
                  <button onClick={() => zoomIn(0.1)}>+</button>
                  <button onClick={() => zoomOut(0.1)}>-</button>
                  <button onClick={() => resetTransform()}>x</button>
                </div>
                <TransformComponent>
                  {getPosterByType(
                    posterType as string,
                    routeData,
                    routeDesignConfig,
                    isInEditMode,
                    isPrintMode
                  )}
                </TransformComponent>
              </>
            )}
          </TransformWrapper>
        </div> */}
        <div>
          {getPosterByType(
            posterType as string,
            routeData,
            routeDesignConfig,
            isInEditMode,
            isPrintMode,
          )}
        </div>
      </>
    );
    return (
      <React.Fragment>
        {!isLoading && isPrintMode
          ? getPosterByType(
              posterType as string,
              routeData,
              routeDesignConfig,
              isInEditMode,
              isPrintMode,
            )
          : !isLoading && editPosterTemplate}
      </React.Fragment>
    );
  };
  return <PosterTemaple />;
}
