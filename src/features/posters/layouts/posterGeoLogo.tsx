/* eslint-disable react/react-in-jsx-scope */
/* eslint-disable react/prop-types */
import { Badge, Image } from "theme-ui";
import TransitLifeCredit from "../../../../components/tranitLifeCredit";
import CustomDrag from "../../../utils/CustomDrag";
import type { PosterLayoutProps } from "../types";
import { useMap } from "../utils";
import styles from "./posterGeoLogo.module.css";

export default function Page({
  routeData,
  routeDesignConfig,
  isInEditMode,
  isPrintMode,
  stopDataFromDB,
  posterID,
  displsyedPatternsFromDB,
}: PosterLayoutProps) {
  const GeoMap = useMap();

  function contains_heb(str: string) {
    return /[\u0590-\u05FF]/.test(str);
  }

  const getDescriptionDetailElement = (detail: string, isFirst: boolean) => (
    <div>
      <Badge
        sx={{
          zIndex: 100,
          fontSize: routeDesignConfig.lineDetailsFontSize || 18,
          fontWeight: "normal",
          padding: 0,
          paddingBottom: isFirst ? 2 : 1,
          fontFamily: routeDesignConfig.font,
        }}
        color="black"
        bg="transparent"
      >
        {detail}
      </Badge>
    </div>
  );
  const PosterGeoLogo = () => (
    <div className={styles.posterContainer}>
      <div
        className={
          routeDesignConfig.descriptionDetails
            ? styles.header
            : styles.headerNoDescriptionDetails
        }
      >
        <CustomDrag id={"logo"} isDrggable={isInEditMode}>
          <div
            style={{
              position: "absolute",
              top: `${routeDesignConfig.agencyLogoTop}px`,
              right: `${routeDesignConfig.agencyLogoRight}px`,
            }}
          >
            <Image
              src={routeDesignConfig.agencyLogoPath}
              sx={{
                width: routeDesignConfig.agencyLogoWidth,
                height: routeDesignConfig.agencyLogoHeight,
              }}
            ></Image>
          </div>
        </CustomDrag>
        <div className={styles.title}>
          <div
            className={
              routeDesignConfig.descriptionDetails
                ? styles.lineDetails
                : styles.lineDetailsNoDescriptionDetails
            }
          >
            <div
              className={
                contains_heb(routeDesignConfig.routeName)
                  ? styles.lineNameAndLogo
                  : styles.lineNameAndLogoHeb
              }
            >
              {routeDesignConfig.logoPath ? (
                <Image
                  src={routeDesignConfig.logoPath}
                  sx={{
                    padding: routeDesignConfig.logoPadding || 0,
                    width: routeDesignConfig.logoWidth || 140,
                    height: routeDesignConfig.logoHeight || 140,
                  }}
                ></Image>
              ) : (
                <CustomDrag id={"lineName"} isDrggable={isInEditMode}>
                  <div
                    className={styles.lineName}
                    style={{
                      color:
                        routeDesignConfig.routeNameColor ||
                        routeDesignConfig.backgroundColor,
                      background:
                        routeDesignConfig.routeNameBackground || "transparent",
                      fontFamily: routeDesignConfig.font,
                      fontSize: routeDesignConfig.logoFontSize || 80,
                      paddingLeft:
                        (routeDesignConfig.routeNameBackground && 15) || 0,
                      paddingRight:
                        (routeDesignConfig.routeNameBackground && 15) || 0,
                      paddingTop:
                        (routeDesignConfig.routeNameBackground &&
                          routeDesignConfig.routeNamePaddingTop) ||
                        5,
                      paddingBottom:
                        (routeDesignConfig.routeNameBackground &&
                          routeDesignConfig.routeNamePaddingBottom) ||
                        5,
                      marginRight:
                        (routeDesignConfig.routeNameBackground && 40) || 0,
                      fontWeight:
                        routeDesignConfig.routeNameFontWeight || "bolder",
                      height:
                        (routeDesignConfig.routeNameBackground &&
                          `${routeDesignConfig.routeNameHeight}px`) ||
                        "auto",
                    }}
                  >
                    {" "}
                    {routeDesignConfig.routeName}
                  </div>
                </CustomDrag>
              )}
              <CustomDrag id={"roudeDesc"} isDrggable={isInEditMode}>
                <Badge
                  sx={{
                    zIndex: 100,
                    fontSize: routeDesignConfig.routeTitleSize || 60,
                    fontWeight:
                      routeDesignConfig.routeTitleFontWeight || "auto",
                    padding: 4,
                    fontFamily: routeDesignConfig.font,
                    color: "black",
                  }}
                  color="black"
                  bg="transparent"
                >
                  {`${routeDesignConfig.routeType} ${routeDesignConfig.routeDesc}`}
                </Badge>
              </CustomDrag>
            </div>
          </div>
          <CustomDrag id={"details"} isDrggable={isInEditMode}>
            <div className={styles.descriptionDetails}>
              {getDescriptionDetailElement(
                routeDesignConfig.descriptionDetails?.numberOfStopsText,
                true,
              )}
              {getDescriptionDetailElement(
                routeDesignConfig.descriptionDetails?.launchDateText,
                false,
              )}
              <br />
              {getDescriptionDetailElement(
                routeDesignConfig.descriptionDetails?.launchDateText,
                false,
              )}
            </div>
          </CustomDrag>
          {routeDesignConfig.descriptionDetails && (
            <div className={styles.divider}></div>
          )}
        </div>
      </div>
      <div
        className={
          routeDesignConfig.descriptionDetails
            ? styles.mapContainer
            : styles.mapContainerNoDescriptionDetails
        }
      >
        <GeoMap
          multiPolyLine={routeData.multiPolyLine}
          stopBackgroundColor={routeDesignConfig.stopBackgroundColor}
          isSingleDot={routeDesignConfig.isSingleDot}
          stops={routeData.stops}
          pathWeight={routeDesignConfig.pathWeight}
          backgroundColor={routeDesignConfig.backgroundColor}
          tileLayerName={routeDesignConfig.tileLayerName}
          pathColor={routeDesignConfig.pathColor}
          mapZoom={routeDesignConfig.mapZoom}
          font={routeDesignConfig.font}
          showMarkers={true}
          isInEditMode={isInEditMode}
          isPrintMode={isPrintMode}
          stopFontSize={routeDesignConfig.stopFontSize}
          stopFontColor={routeDesignConfig.stopFontColor}
          stopIDsToDisplayFromConfig={
            routeDesignConfig.stopIDsToDisplayFromConfig
          }
          stopColor={routeDesignConfig.stopColor}
          stopCircleSize={routeDesignConfig.stopCircleSize}
          patterns={undefined}
          mapOpacity={undefined}
          showGeoLayer={undefined}
          smoothFactor={undefined}
          stopDataFromDB={stopDataFromDB}
          posterID={posterID}
          displsyedPatternsFromDB={displsyedPatternsFromDB}
        />
      </div>
      <div
        className={
          routeDesignConfig.descriptionDetails
            ? styles.transitLifeCred
            : styles.transitLifeCredNoDescriptionDetails
        }
      >
        <TransitLifeCredit creditFontSize={routeDesignConfig.creditFontSize} />
      </div>
    </div>
  );
  return <PosterGeoLogo />;
}
