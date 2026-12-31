export type TimeOfDay = 'morning' | 'noon' | 'golden-hour' | 'dusk';

export const TIME_OF_DAY_ORDER: TimeOfDay[] = [
  'morning',
  'noon',
  'golden-hour',
  'dusk',
];

export const CAMPUS_ORIGIN = {
  lat: 33.6498708,
  lon: 73.1559487,
  radiusMeters: 650,
  name: 'COMSATS University Islamabad',
} as const;

export const PLAYER_CONFIG = {
  walkSpeed: 5.8,
  sprintSpeed: 10.5,
  jumpVelocity: 7.8,
  gravity: -20,
  capsuleHalfHeight: 0.55,
  capsuleRadius: 0.35,
  eyeHeight: 1.6,
  floorHeight: 3.0,
  thirdPersonDistance: 4.8,
  thirdPersonIndoorDistance: 3.0,
  thirdPersonMinDistance: 0.55,
  thirdPersonMinZoom: 2.0,
  thirdPersonMaxZoom: 9.0,
  thirdPersonIndoorMaxZoom: 3.6,
  cameraCollisionBuffer: 0.25,
  targetAvatarHeight: 1.75,
  shoulderHeight: 1.45,
} as const;

export const BIKE_CONFIG = {
  topSpeed: 26.0, // ~2.5x sprint speed (94 km/h)
  reverseTopSpeed: 5.0,
  acceleration: 18.0,
  brakeDeceleration: 28.0,
  coastFriction: 5.5,
  turnRate: 2.2,
  maxLeanAngle: 0.36,
  wheelRadius: 0.34,
  summonDistance: 2.35,
  interactDistance: 2.7,
  dismountSideOffset: 1.2,
} as const;

export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface GraphicsQualityPreset {
  label: string;
  dpr: [number, number];
  shadowMapSize: number;
  shadowsEnabled: boolean;
  fogNear: number;
  fogFar: number;
  propDensity: number;
}

export const QUALITY_PRESETS: Record<GraphicsQuality, GraphicsQualityPreset> = {
  low: {
    label: 'Low',
    dpr: [0.75, 1],
    shadowMapSize: 1024,
    shadowsEnabled: false,
    fogNear: 120,
    fogFar: 520,
    propDensity: 0.4,
  },
  medium: {
    label: 'Medium',
    dpr: [1, 1.5],
    shadowMapSize: 2048,
    shadowsEnabled: true,
    fogNear: 200,
    fogFar: 820,
    propDensity: 0.78,
  },
  high: {
    label: 'High',
    dpr: [1, 2],
    shadowMapSize: 2048,
    shadowsEnabled: true,
    fogNear: 240,
    fogFar: 1100,
    propDensity: 1.0,
  },
};

export const PORTAL_POCKET_Y = -80;

export interface TimeOfDayPreset {
  label: string;
  sunPosition: [number, number, number];
  sunColor: string;
  sunIntensity: number;
  ambientIntensity: number;
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
  skyTurbidity: number;
  skyRayleigh: number;
  fogColor: string;
  exposure: number;
}

export const TIME_OF_DAY_PRESETS: Record<TimeOfDay, TimeOfDayPreset> = {
  morning: {
    label: 'Morning',
    sunPosition: [128, 76, 86],
    sunColor: '#fff0d4',
    sunIntensity: 2.55,
    ambientIntensity: 0.34,
    hemiSkyColor: '#bfd9ff',
    hemiGroundColor: '#5c664e',
    hemiIntensity: 0.88,
    skyTurbidity: 4.0,
    skyRayleigh: 1.15,
    fogColor: '#d3e0ec',
    exposure: 1.04,
  },
  noon: {
    label: 'Noon',
    sunPosition: [38, 165, 48],
    sunColor: '#fff9ee',
    sunIntensity: 2.95,
    ambientIntensity: 0.38,
    hemiSkyColor: '#cce4ff',
    hemiGroundColor: '#677359',
    hemiIntensity: 0.94,
    skyTurbidity: 2.8,
    skyRayleigh: 0.85,
    fogColor: '#dae6f0',
    exposure: 1.06,
  },
  'golden-hour': {
    label: 'Golden Hour',
    sunPosition: [-145, 34, 62],
    sunColor: '#ffba73',
    sunIntensity: 2.35,
    ambientIntensity: 0.3,
    hemiSkyColor: '#f0be96',
    hemiGroundColor: '#524738',
    hemiIntensity: 0.72,
    skyTurbidity: 8.2,
    skyRayleigh: 2.35,
    fogColor: '#e0c9b2',
    exposure: 1.05,
  },
  dusk: {
    label: 'Dusk',
    sunPosition: [-160, 8, -40],
    sunColor: '#90a2e6',
    sunIntensity: 0.82,
    ambientIntensity: 0.28,
    hemiSkyColor: '#3b4d7c',
    hemiGroundColor: '#222633',
    hemiIntensity: 0.62,
    skyTurbidity: 10,
    skyRayleigh: 3.5,
    fogColor: '#27304a',
    exposure: 0.95,
  },
};
