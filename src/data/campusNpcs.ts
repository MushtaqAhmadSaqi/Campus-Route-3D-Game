export interface CampusNpcSpec {
  id: string;
  name: string;
  role: string;
  avatarColor: string;
  position: [number, number, number];
  yaw: number;
  tip: string;
  routeTargetName: string;
  routeTargetPos: [number, number];
}

/**
 * 4 friendly idle campus NPCs placed near recognizable COMSATS landmarks
 * using exact `campus_metadata.json` world coordinates (heights are dynamically
 * snapped onto the sloped `terrain_satellite` mesh at runtime).
 */
export const CAMPUS_NPCS: CampusNpcSpec[] = [
  {
    id: 'npc-ayesha',
    name: 'Ayesha',
    role: 'Campus Guide',
    avatarColor: '#34d399',
    position: [69.8, 1.0, -267.8],
    yaw: -0.6,
    tip: 'Welcome to COMSATS University Islamabad! Head straight down the boulevard to explore Academic Blocks, the Mosque, and Junaid Zaidi Library — or press R outdoors to summon your bike!',
    routeTargetName: 'Junaid Zaidi Library',
    routeTargetPos: [-120.0, 56.0],
  },
  {
    id: 'npc-bilal',
    name: 'Bilal',
    role: 'Library Prefect',
    avatarColor: '#fbbf24',
    position: [-114.0, -4.0, 52.0],
    yaw: 0.4,
    tip: 'The Junaid Zaidi Library is the quiet heart of campus. Press M anytime to open the satellite map and plot the shortest A* route between departments!',
    routeTargetName: 'Student Service Center (Cafe)',
    routeTargetPos: [-88.0, 146.0],
  },
  {
    id: 'npc-zainab',
    name: 'Zainab',
    role: 'Cafe Regular',
    avatarColor: '#fb7185',
    position: [-82.0, -4.0, 142.0],
    yaw: 2.3,
    tip: 'Need a chai break after lab? Press T to cycle to Golden Hour or Dusk — the campus facades and streetlamps glow warmly across the sloped walkways!',
    routeTargetName: 'COMSATS University Mosque',
    routeTargetPos: [10.0, -238.0],
  },
  {
    id: 'npc-usman',
    name: 'Usman',
    role: 'Physics Senior',
    avatarColor: '#a78bfa',
    position: [14.0, -1.8, -98.0],
    yaw: 1.1,
    tip: 'Hit P to invite friends with a 4-letter room code, switch to Bike Grand Prix, Hide & Seek, or try the Campus Scavenger Hunt across the real Islamabad hills!',
    routeTargetName: 'Academic Block 1',
    routeTargetPos: [30.0, -135.0],
  },
];
