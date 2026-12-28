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

  const { posterID } = usePosterContext();
  const { data: poster } = usePoster(posterID);
  const savePoster = useSavePoster(posterID);
  const elementKey = `element_${props.id}`;

  useEffect(() => {
    const pos = poster?.[elementKey] as { x: number; y: number } | undefined;
    if (pos) {
      setX(pos.x);
      setY(pos.y);
    }
  }, [poster, elementKey]);

  const customDraggbleSaveData = (x: number, y: number) => {
    savePoster.mutate({ posterID, [elementKey]: { x, y } });
  };

  const handleStop: DraggableEventHandler = (_event, dragElement) => {
    setX(dragElement.x);
    setY(dragElement.y);
    customDraggbleSaveData(dragElement.x, dragElement.y);
  };

  return (
    <Draggable
      nodeRef={nodeRef}
      disabled={!props.isDrggable}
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
