import type { Coordinates, GoogleScene } from "./site-map";

export const radians = Math.PI / 180;
export const wrapHeading = (degrees: number) => ((degrees % 360) + 360) % 360;

export function offsetSitePosition(origin: Coordinates, east: number, north: number): Coordinates {
  if (!east && !north) return origin;
  const distance = Math.hypot(east, north) / 6371008.8;
  const bearing = Math.atan2(east, north);
  const from = origin.lat * radians;
  const latitude = Math.asin(Math.sin(from) * Math.cos(distance) + Math.cos(from) * Math.sin(distance) * Math.cos(bearing));
  const longitude = Math.atan2(Math.sin(bearing) * Math.sin(distance) * Math.cos(from), Math.cos(distance) - Math.sin(from) * Math.sin(latitude));
  return { lat: latitude / radians, lng: wrapHeading(origin.lng + longitude / radians + 180) - 180 };
}

/** Freeze the camera for this gesture and project pointer motion onto a horizontal plane. */
export function siteDragProjection(map: GoogleScene["map"], origin: Coordinates, startX: number, startY: number, hitAltitude?: number) {
  const rect = map.getBoundingClientRect();
  if (!rect.height || !Number.isFinite(map.range) || map.range <= 0) return null;
  const heading = map.heading * radians, tilt = map.tilt * radians, roll = (map.roll ?? 0) * radians;
  const cameraEast = Math.sin(heading), cameraNorth = Math.cos(heading);
  const down = Math.cos(tilt), forward = Math.sin(tilt);
  const centerAltitude = map.center?.altitude ?? 0;
  const cameraAltitude = map.cameraPosition?.altitude ?? centerAltitude + map.range * down;
  const planeAltitude = hitAltitude !== undefined && Number.isFinite(hitAltitude) && cameraAltitude - hitAltitude >= 1
    ? hitAltitude : centerAltitude;
  const height = cameraAltitude - planeAltitude;
  if (!Number.isFinite(height) || height <= 0) return null;

  const unitsPerPixel = 2 * Math.tan((map.fov ?? 35) * radians / 2) / rect.height;
  const middleX = rect.left + rect.width / 2, middleY = rect.top + rect.height / 2;
  const cosRoll = Math.cos(roll), sinRoll = Math.sin(roll);
  const planePoint = (clientX: number, clientY: number) => {
    const screenX = (clientX - middleX) * unitsPerPixel, screenY = (middleY - clientY) * unitsPerPixel;
    const right = screenX * cosRoll + screenY * sinRoll, up = screenY * cosRoll - screenX * sinRoll;
    const descent = down - up * forward;
    if (descent < .05) return null;
    const distance = height / descent;
    const across = right * distance, along = (forward + up * down) * distance;
    return { east: across * cameraNorth + along * cameraEast, north: along * cameraNorth - across * cameraEast };
  };
  const start = planePoint(startX, startY);
  if (!start) return null;
  return (clientX: number, clientY: number): Coordinates | null => {
    const next = planePoint(clientX, clientY);
    return next && offsetSitePosition(origin, next.east - start.east, next.north - start.north);
  };
}
