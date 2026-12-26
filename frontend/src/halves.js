// The pieces of a sliced fruit's picture.
//
// A fruit's picture is a rectangle `width` by `height`. A vertical split cuts it top to bottom into a left and a
// right piece; a horizontal split cuts it side to side into a top and a bottom piece. The two pieces of a split
// always cover the whole picture, with no gap and no overlap, also when a side has an odd length.
export function halfRects(width, height) {
  const midX = Math.floor(width / 2);
  const midY = Math.floor(height / 2);
  return {
    left: { x: 0, y: 0, width: midX, height },
    right: { x: midX, y: 0, width: width - midX, height },
    top: { x: 0, y: 0, width, height: midY },
    bottom: { x: 0, y: midY, width, height: height - midY },
  };
}

// Where on its own piece each half is pinned to its position: on the cut line. Two halves at the same position
// then sit exactly as the whole fruit did. (0, 0) is a piece's top left corner and (1, 1) its bottom right.
export const HALF_ANCHORS = {
  left: { x: 1, y: 0.5 },
  right: { x: 0, y: 0.5 },
  top: { x: 0.5, y: 1 },
  bottom: { x: 0.5, y: 0 },
};
