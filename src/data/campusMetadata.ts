import rawCampusMetadata from './campus_metadata.json';

export interface MainGateMetadata {
  osm_id: string;
  tags: Record<string, string>;
  lat: number;
  lon: number;
  elevation_asl_m: number;
  position: [number, number, number];
  eye_position: [number, number, number];
  inward_direction: [number, number, number];
  yaw_rad: number;
  yaw_deg: number;
  look_at: [number, number, number];
  direction_method: string;
}

export interface MetadataBuilding {
  osm_id: string;
  name: string | null;
  building_type: string;
  amenity: string | null;
  is_mosque: boolean;
  height_m: number;
  levels: number;
  area_sqm: number;
  position: [number, number, number];
  roof_y: number;
}

export interface CampusMetadata {
  campus: {
    name: string;
    osm_id: string;
    requested_center_lat_lon: [number, number];
    boundary_centroid_lat_lon: [number, number];
    area_sqm: number;
    bounds_meters: {
      min: [number, number, number];
      max: [number, number, number];
      size: [number, number, number];
    };
  };
  coordinate_system: {
    framework: string;
    up_axis: string;
    handedness: string;
    units: string;
    axes: Record<string, string>;
    centered_at: [number, number, number];
  };
  elevation: {
    source: string;
    min_asl_m: number;
    max_asl_m: number;
    mean_asl_m: number;
    origin_y_asl_m: number;
    total_relief_m: number;
  };
  main_gate: MainGateMetadata;
  stats: {
    mesh_count: number;
    building_count: number;
    mosque_count: number;
    road_segments: number;
    tree_count: number;
    total_vertices: number;
    total_triangles: number;
    glb_size_mb: number;
    satellite_imagery: string;
  };
  buildings: MetadataBuilding[];
}

export const campusMetadata = rawCampusMetadata as unknown as CampusMetadata;

export function findMetadataBuilding(nameSubstring: string): MetadataBuilding | undefined {
  const lower = nameSubstring.toLowerCase();
  return campusMetadata.buildings.find((b) => (b.name || '').toLowerCase().includes(lower));
}

export function numericOsmId(osmId: string): number | null {
  const parts = osmId.split('/');
  const num = Number(parts[parts.length - 1]);
  return Number.isFinite(num) ? num : null;
}
