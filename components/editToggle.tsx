/* eslint-disable react/prop-types */

import React from "react";
import { Button } from "theme-ui";

interface EditToggleProps {
  isInEditMode: boolean;
  setIsInEditMode: (isInEditMode: boolean) => void;
}

const EditToggle = ({ isInEditMode, setIsInEditMode }: EditToggleProps) => {
  return (
    <Button
      onClick={() => {
        setIsInEditMode(!isInEditMode);
      }}
    >
      {isInEditMode ? "Finish" : "Edit"}
    </Button>
  );
};
export default EditToggle;
