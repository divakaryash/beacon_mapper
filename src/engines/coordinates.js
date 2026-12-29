import {boundsOf,rotatedPoint} from './geometry.js';
export function snapPoint(point, gridSize, enabled = true) {
  if (!enabled || !gridSize)
    return point;
  return { x: Math.round(point.x / gridSize) * gridSize, y: Math.round(point.y / gridSize) * gridSize };
}
export function clientToWorld(event, svg) {
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  const transformed = point.matrixTransform((svg.querySelector('[data-map-world]')||svg).getScreenCTM().inverse());
  return { x: transformed.x, y: transformed.y };
}
export function zoomView(view, factor, anchor) {
  const width = Math.max(21, Math.min(100_000, view.width / factor));
  const height = width * view.height / view.width;
  const ratioX = (anchor.x - view.x) / view.width;
  const ratioY = (anchor.y - view.y) / view.height;
  return { x: anchor.x - width * ratioX, y: anchor.y - height * ratioY, width, height };
}
export function fitView(contentWidth, contentHeight, viewportWidth, viewportHeight, padding = 48) {
  const ratio = Math.max(contentWidth / Math.max(1, viewportWidth - padding * 2), contentHeight / Math.max(1, viewportHeight - padding * 2));
  const width = viewportWidth * ratio;
  const height = viewportHeight * ratio;
  return { x: (contentWidth - width) / 2, y: (contentHeight - height) / 2, width, height };
}
export const pixelsToMeters = (pixels, metersPerPixel) => pixels * metersPerPixel;
export const metersToPixels = (meters, metersPerPixel) => meters / metersPerPixel;

export function fitImageView(bounds,viewportWidth,viewportHeight,top=0,bottom=0){
  const usableHeight=Math.max(1,viewportHeight-top-bottom);
  const view=fitView(bounds.width,bounds.height,viewportWidth,usableHeight,16);
  const scale=view.width/Math.max(1,viewportWidth);
  return {x:view.x+bounds.x,y:view.y+bounds.y-top*scale,width:view.width,height:viewportHeight*scale};
}

export function rotatedViewport(view,angle){
  const center={x:view.x+view.width/2,y:view.y+view.height/2};
  return {...boundsOf({points:[[view.x,view.y],[view.x+view.width,view.y],[view.x+view.width,view.y+view.height],[view.x,view.y+view.height]].map(([x,y])=>rotatedPoint({x,y},center,-angle))}),scaleWidth:view.width};
}
export function panView(view,dx,dy,pixelWidth,pixelHeight,angle=0){
  const delta=rotatedPoint({x:dx*view.width/pixelWidth,y:dy*view.height/pixelHeight},{x:0,y:0},-angle);
  return {...view,x:view.x-delta.x,y:view.y-delta.y};
}
export function mapRotation(angle){return ((angle%360)+360)%360;}

export function viewportToWorld(point, view, viewport, angle = 0) {
    const center = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
    return rotatedPoint({
        x: view.x + (point.clientX - viewport.left) * view.width / viewport.width,
        y: view.y + (point.clientY - viewport.top) * view.height / viewport.height,
    }, center, -angle);
}

export function resizeView(view, viewport) {
    const height = view.width * viewport.height / viewport.width;
    return { ...view, y: view.y + (view.height - height) / 2, height };
}

export function gestureView(view, anchor, center, viewport, zoomFactor, angle) {
    const next = zoomView(view, zoomFactor, anchor);
    const offset = rotatedPoint(
        {
            x: (center.x - viewport.left - viewport.width / 2) * next.width / viewport.width,
            y: (center.y - viewport.top - viewport.height / 2) * next.height / viewport.height,
        },
        { x: 0, y: 0 },
        -angle
    );

    return {
        ...next,
        x: anchor.x - offset.x - next.width / 2,
        y: anchor.y - offset.y - next.height / 2,
    };
}
