export type TimeOfDay = 'morning' | 'noon' | 'golden-hour' | 'dusk';

export const TIME_OF_DAY_ORDER: TimeOfDay[] = [
  'morning',
  'noon',
  'golden-hour',
  'dusk',
];

export const CAMPUS_ORIGIN = {
  lat: 33.6518,
  lon: 73.1566,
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
  summonDistance: 2.5,
  interactDistance: 2.5,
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
    shadowMapSize: 512,
    shadowsEnabled: false,
    fogNear: 75,
    fogFar: 280,
    propDensity: 0.35,
  },
  medium: {
    label: 'Medium',
    dpr: [1, 1.5],
    shadowMapSize: 1024,
    shadowsEnabled: true,
    fogNear: 115,
    fogFar: 460,
    propDensity: 0.7,
  },
  high: {
    label: 'High',
    dpr: [1, 2],
    shadowMapSize: 2048,
    shadowsEnabled: true,
    fogNear: 140,
    fogFar: 620,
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
    sunPosition: [120, 68, 90],
    sunColor: '#fff1d6',
    sunIntensity: 2.35,
    ambientIntensity: 0.38,
    hemiSkyColor: '#bfd9ff',
    hemiGroundColor: '#5c6b52',
    hemiIntensity: 0.85,
    skyTurbidity: 4.5,
    skyRayleigh: 1.1,
    fogColor: '#cfdceb',
    exposure: 1.0,
  },
  noon: {
    label: 'Noon',
    sunPosition: [35, 160, 45],
    sunColor: '#fffaf0',
    sunIntensity: 2.8,
    ambientIntensity: 0.44,
    hemiSkyColor: '#c9e4ff',
    hemiGroundColor: '#69785e',
    hemiIntensity: 0.95,
    skyTurbidity: 3.2,
    skyRayleigh: 0.8,
    fogColor: '#d7e4ef',
    exposure: 1.02,
  },
  'golden-hour': {
    label: 'Golden Hour',
    sunPosition: [-140, 32, 65],
    sunColor: '#ffbf7a',
    sunIntensity: 2.2,
    ambientIntensity: 0.34,
    hemiSkyColor: '#f2c19c',
    hemiGroundColor: '#544a3c',
    hemiIntensity: 0.72,
    skyTurbidity: 8.5,
    skyRayleigh: 2.4,
    fogColor: '#dec6ad',
    exposure: 1.05,
  },
  dusk: {
    label: 'Dusk',
    sunPosition: [-160, 8, -40],
    sunColor: '#98a6e8',
    sunIntensity: 0.85,
    ambientIntensity: 0.32,
    hemiSkyColor: '#3f5182',
    hemiGroundColor: '#252936',
    hemiIntensity: 0.65,
    skyTurbidity: 10,
    skyRayleigh: 3.5,
    fogColor: '#2c344f',
    exposure: 0.96,
  },
};
