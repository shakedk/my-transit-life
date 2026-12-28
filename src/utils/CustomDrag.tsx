/* eslint-disable react/prop-types */
import React, { useEffect, useRef, useState } from "react";
import Draggable, { type DraggableEventHandler } from "react-draggable";
import { usePoster, useSavePoster } from "../features/posters/api";
import { usePosterContext } from "../features/posters/PosterContext";

interface CustomDragProps {
  id: string;
  isDrggable: boolean;
  children: React.ReactElement;
  cancel?: string;
  onMouseDown?: (event: MouseEvent) => void;
}

const CustomDrag = (props: CustomDragProps) => {
  // React 19 has no findDOMNode, so react-draggable needs a ref to the dragged node.
  const nodeRef = useRef<HTMLElement>(null);
  const child = React.Children.only(props.children) as React.ReactElement<{
    ref?: React.Ref<HTMLElement>;
  }>;
  const [x, setX] = useState(0);
  const [y, setY] = useState(0);

  const { posterID, canEdit } = usePosterContext();
  const { data: poster } = usePoster(posterID);
  const savePoster = useSavePoster(posterID);
  const position = poster?.elements[props.id];

  useEffect(() => {
    if (position) {
      setX(position.x);
      setY(position.y);
    }
  }, [position]);

  const customDraggbleSaveData = (x: number, y: number) => {
    savePoster.mutate({ elements: { [props.id]: { x, y } } });
  };

  const handleStop: DraggableEventHandler = (_event, dragElement) => {
    setX(dragElement.x);
    setY(dragElement.y);
    customDraggbleSaveData(dragElement.x, dragElement.y);
  };

  return (
    <Draggable
      nodeRef={nodeRef}
      disabled={!props.isDrggable || !canEdit}
      onStop={handleStop}
      position={{ x: x, y: y }}
      onMouseDown={props.onMouseDown}
      cancel={props.cancel}
    >
      {React.cloneElement(child, { ref: nodeRef })}
    </Draggable>
  );
};

export default CustomDrag;
