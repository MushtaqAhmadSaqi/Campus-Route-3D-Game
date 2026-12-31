export type LatLon = [number, number];

export interface OsmBuilding {
  id: number;
  name?: string;
  buildingType: string;
  levels?: number;
  height?: number;
  minHeight?: number;
  polygon: LatLon[];
  hasOsmIndoor: boolean;
  selfIndoorRoom?: boolean;
  entrancePoint?: LatLon;
  tags: Record<string, string>;
}

export interface OsmRoad {
  id: number;
  highway: string;
  name?: string;
  points: LatLon[];
  width: number;
  isSteps?: boolean;
  isIndoor?: boolean;
  level?: string;
  minHeight?: number;
  height?: number;
  incline?: string;
  tags: Record<string, string>;
}

export interface OsmArea {
  id: number;
  kind: 'park' | 'pitch' | 'garden' | 'playground' | 'parking' | 'other';
  name?: string;
  polygon: LatLon[];
  tags: Record<string, string>;
}

export interface OsmPointProp {
  id: number;
  kind: 'tree' | 'bench' | 'water_cooler' | 'amenity';
  lat: number;
  lon: number;
  name?: string;
  amenity?: string;
  level?: number;
  tags: Record<string, string>;
}

export interface OsmIndoorSpace {
  id: number;
  kind: 'room' | 'corridor' | 'area' | 'wall';
  name?: string;
  roomType?: string;
  amenity?: string;
  level: number;
  levels?: number[];
  minHeight: number;
  height: number;
  polygon: LatLon[];
  isClosed: boolean;
  buildingId?: number;
  tags: Record<string, string>;
}

export interface OsmIndoorStair {
  id: number;
  name?: string;
  points: LatLon[];
  level: number;
  minHeight: number;
  height: number;
  incline: 'up' | 'down';
  buildingId?: number;
  tags: Record<string, string>;
}

export interface OsmElevator {
  id: number;
  name?: string;
  lat: number;
  lon: number;
  levels: number[];
  buildingId?: number;
  tags: Record<string, string>;
}

export interface OsmDoorNode {
  id: number;
  kind: 'door' | 'entrance';
  lat: number;
  lon: number;
  level?: number;
  name?: string;
  tags: Record<string, string>;
}

export interface OsmGate {
  id: number;
  name: string;
  center: LatLon;
  endpoints: [LatLon, LatLon];
  width: number;
  axisYaw: number;
  inwardYaw: number;
  isMainGate: boolean;
}

export interface BoundaryOpening {
  center: LatLon;
  width: number;
  label?: string;
}

export interface CampusOsmData {
  meta: {
    source: string;
    fetchedAt: string;
    center: { lat: number; lon: number };
    radiusMeters: number;
    counts: {
      buildings: number;
      osmIndoorBuildings: number;
      roads: number;
      areas: number;
      trees: number;
      benches: number;
      waterCoolers: number;
      otherAmenities: number;
      indoorSpaces: number;
      indoorStairs: number;
      elevators: number;
      doors: number;
    };
  };
  campusBoundary: LatLon[];
  gates: OsmGate[];
  mainGate: OsmGate;
  boundaryOpenings: BoundaryOpening[];
  spawnPoint: {
    lat: number;
    lon: number;
    yaw?: number;
    label: string;
  };
  buildings: OsmBuilding[];
  roads: OsmRoad[];
  areas: OsmArea[];
  props: OsmPointProp[];
  indoor: {
    spaces: OsmIndoorSpace[];
    stairs: OsmIndoorStair[];
    elevators: OsmElevator[];
    doors: OsmDoorNode[];
  };
}
