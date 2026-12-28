import React from 'react';
import { Badge } from "theme-ui";
interface TransitLifeCreditProps {
  creditFontSize?: number | string;
  font?: string;
}

const TransitLifeCredit = (props: TransitLifeCreditProps) => {
  const { creditFontSize, font } = props;
  return (
    <Badge
      sx={{
        zIndex: 100,
        fontSize: creditFontSize || 14, 
        fontWeight: "normal",
        padding: 0,
        fontFamily: font || "Oswald",
      }}
      p={0}
      color="black"
      bg="transparent"
    >
      Produced by www.transitlife.co
    </Badge>
  );
};

export default TransitLifeCredit;
