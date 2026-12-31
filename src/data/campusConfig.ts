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

export type WeatherMode = 'clear' | 'windy' | 'rain';

export const WEATHER_ORDER: WeatherMode[] = ['clear', 'windy', 'rain'];

export interface WeatherPreset {
  label: string;
  windStrength: number;
  rainFactor: number;
  fogDensityMult: number;
  sunDim: number;
  skyTurbidityAdd: number;
  overcastTint: number;
}

export const WEATHER_PRESETS: Record<WeatherMode, WeatherPreset> = {
  clear: {
    label: 'Clear',
    windStrength: 0.55,
    rainFactor: 0,
    fogDensityMult: 1.0,
    sunDim: 1.0,
    skyTurbidityAdd: 0,
    overcastTint: 0,
  },
  windy: {
    label: 'Windy',
    windStrength: 1.45,
    rainFactor: 0,
    fogDensityMult: 1.12,
    sunDim: 0.94,
    skyTurbidityAdd: 1.4,
    overcastTint: 0.08,
  },
  rain: {
    label: 'Rain',
    windStrength: 1.75,
    rainFactor: 1.0,
    fogDensityMult: 1.65,
    sunDim: 0.58,
    skyTurbidityAdd: 5.5,
    overcastTint: 0.42,
  },
};

export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface GraphicsQualityPreset {
  label: string;
  dpr: [number, number];
  shadowMapSize: number;
  shadowsEnabled: boolean;
  fogNear: number;
  fogFar: number;
  fogDensityScale: number;
  propDensity: number;
  grassCount: number;
  particleCount: number;
  postProcessing: boolean;
}

export const QUALITY_PRESETS: Record<GraphicsQuality, GraphicsQualityPreset> = {
  low: {
    label: 'Low',
    dpr: [0.75, 1],
    shadowMapSize: 1024,
    shadowsEnabled: true,
    fogNear: 120,
    fogFar: 520,
    fogDensityScale: 1.25,
    propDensity: 0.4,
    grassCount: 2000,
    particleCount: 48,
    postProcessing: false,
  },
  medium: {
    label: 'Medium',
    dpr: [1, 1.5],
    shadowMapSize: 2048,
    shadowsEnabled: true,
    fogNear: 200,
    fogFar: 820,
    fogDensityScale: 1.0,
    propDensity: 0.78,
    grassCount: 8000,
    particleCount: 110,
    postProcessing: true,
  },
  high: {
    label: 'High',
    dpr: [1, 2],
    shadowMapSize: 2048,
    shadowsEnabled: true,
    fogNear: 240,
    fogFar: 1100,
    fogDensityScale: 0.88,
    propDensity: 1.0,
    grassCount: 18000,
    particleCount: 160,
    postProcessing: true,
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
  fogDensity: number;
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
    fogColor: '#cfe0ef',
    fogDensity: 0.00105,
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
    fogColor: '#dce8f4',
    fogDensity: 0.00082,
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
    fogColor: '#e3c4a4',
    fogDensity: 0.00122,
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
    fogColor: '#232c46',
    fogDensity: 0.00175,
    exposure: 0.95,
  },
};
